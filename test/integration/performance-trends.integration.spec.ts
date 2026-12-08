import { readFileSync } from "node:fs";
import { createValidationPipe } from "../../src/common/validation";
import {
  TestDatabase,
  createFixtureUser,
  clerkToken,
} from "../helpers/clerk-fixtures";
import { DashboardService } from "../../src/analytics/dashboard.service";
import { randomUUID } from "node:crypto";
const url = process.env.TEST_DATABASE_URL;
(url ? describe : describe.skip)("private All Received trends", () => {
  let db: TestDatabase,
    service: DashboardService,
    actor: string,
    author: string,
    other: string,
    sportId: string,
    skillId: string,
    secondSkill: string;
  const from = new Date("2026-10-01T04:00:00Z"),
    before = new Date("2026-11-01T04:00:00Z");
  const filters = () => ({
    from,
    before,
    period: "ALL",
    timeZone: "America/New_York",
    skillCategories: [skillId],
  });
  beforeAll(async () => {
    db = new TestDatabase({ datasources: { db: { url } } });
    service = new DashboardService(db as never);
    const sport = await db.sport.findUniqueOrThrow({
      where: { slug: "beach-volleyball" },
      include: { skills: true },
    });
    sportId = sport.id;
    skillId = sport.skills.find((s) => s.slug === "passing")!.id;
    secondSkill = sport.skills.find((s) => s.slug === "serving")!.id;
  });
  beforeEach(() => {
    [actor, author, other] = Array.from(
      { length: 3 },
      () => createFixtureUser().id,
    );
  });
  afterAll(() => db.$disconnect());
  const review = (extra: any = {}, rating = 4) =>
    db.feedback.create({
      data: {
        recipientId: actor,
        reviewerId: author,
        sportId,
        status: "PUBLISHED",
        submittedById: author,
        submittedAt: new Date("2026-10-10T13:00:00Z"),
        createdAt: new Date("2026-10-10T13:00:00Z"),
        privateAnalyticsAllowed: true,
        privateAnalyticsConsentAt: new Date(),
        privacyNoticeVersion: "feedback-privacy-v1",
        ratings: { create: { skillId, rating } },
        ...extra,
      },
    });
  const primary = (r: any) =>
    r.summaries.find((s: any) => s.dataset === "SELECTED");
  it("includes authorized pending/rejected, registered, guest and general observations by default", async () => {
    await review({}, 5);
    await review({ status: "PENDING" }, 3);
    await review({ status: "REJECTED", rejectedAt: new Date() }, 1);
    await review({ reviewerId: null, guestName: "Guest" }, 3);
    const result = await service.trends(actor, filters());
    expect(primary(result)).toMatchObject({
      reviewCount: 4,
      observationCount: 4,
      average: 3,
    });
    expect(result.points).toHaveLength(1);
  });
  it("excludes deleted, hidden, moderation denied, withdrawn permission, other recipients and assigned private drafts", async () => {
    await review();
    await review({ status: "DELETED" });
    await review({ status: "HIDDEN" });
    await review({ recipientId: other });
    await review({ privateAnalyticsAllowed: false });
    await review({ status: "PENDING", approvalRequired: true });
    await review({ status: "REJECTED", approvalRequired: true });
    const blocked = await review();
    await db.feedbackAnalysisJob.update({
      where: { feedbackId: blocked.id },
      data: { moderation: "BLOCK" },
    });
    expect(primary(await service.trends(actor, filters())).reviewCount).toBe(1);
  });
  it("supports approved-only and custom filters and compares both datasets", async () => {
    await review({}, 5);
    await review({ status: "PENDING" }, 1);
    expect(
      primary(
        await service.trends(actor, {
          ...filters(),
          feedbackSource: "APPROVED_ONLY",
        }),
      ),
    ).toMatchObject({ reviewCount: 1, average: 5 });
    expect(
      primary(
        await service.trends(actor, {
          ...filters(),
          feedbackSource: "CUSTOM",
          feedbackStatuses: ["PENDING"],
        }),
      ),
    ).toMatchObject({ reviewCount: 1, average: 1 });
    const r = await service.trends(actor, {
      ...filters(),
      compareApprovedVsAll: true,
    });
    expect(r.points.map((p) => [p.dataset, p.average])).toEqual(
      expect.arrayContaining([
        ["ALL_RECEIVED", 3],
        ["APPROVED_ONLY", 5],
      ]),
    );
    expect(
      primary(
        await service.trends(actor, {
          ...filters(),
          feedbackSource: "CUSTOM",
          feedbackStatuses: [],
        }),
      ).reviewCount,
    ).toBe(0);
  });
  it("honors routine guest numerical authorization without an AI grant", async () => {
    await review(
      {
        reviewerId: null,
        guestName: "Guest",
        submittedById: null,
        privateAnalyticsAllowed: false,
        guestSubmissionAuthorization: {
          version: 1,
          method: "DIRECT_GUEST_FORM",
          noticeVersion: "guest-feedback-v2",
          termsVersion: "feedback-submission-v1",
          noticeId: randomUUID(),
          noticeServedAt: "2026-10-09T00:00:00Z",
          acknowledgedAt: "2026-10-09T00:00:01Z",
          purposes: ["STORAGE", "PRIVATE_ANALYTICS"],
        },
      },
      4.2,
    );
    expect(primary(await service.trends(actor, filters()))).toMatchObject({
      average: 4.2,
      reviewCount: 1,
    });
  });
  it("deduplicates combined match associations and counts distinct reviews across multiple skills", async () => {
    const f = await review({
      ratings: {
        create: [
          { skillId, rating: 4 },
          { skillId: secondSkill, rating: 2 },
        ],
      },
    });
    const games = await Promise.all(
      [0, 1, 2].map(() =>
        db.match.create({
          data: { createdById: actor, sportId, status: "COMPLETED" },
        }),
      ),
    );
    await db.feedbackMatch.createMany({
      data: games.map((m) => ({ feedbackId: f.id, matchId: m.id })),
    });
    const r = await service.trends(actor, {
      ...filters(),
      skillCategories: [skillId, secondSkill],
    });
    expect(primary(r)).toMatchObject({
      reviewCount: 1,
      observationCount: 2,
      average: 3,
    });
  });
  it("uses actual submission date, local calendar boundaries and weighted rolling observations without zero days", async () => {
    await review({ submittedAt: new Date("2026-10-10T03:30:00Z") }, 2);
    await review({ submittedAt: new Date("2026-10-10T15:00:00Z") }, 5);
    await review({ submittedAt: new Date("2026-10-12T15:00:00Z") }, 5);
    const r = await service.trends(actor, {
      ...filters(),
      aggregation: "ROLLING_AVERAGE",
      rollingDays: 7,
    });
    expect(r.points.map((p) => p.date)).toEqual([
      "2026-10-09",
      "2026-10-10",
      "2026-10-12",
    ]);
    expect(r.points.at(-1)!.average).toBe(4);
    const exact = await service.trends(actor, {
      ...filters(),
      from: new Date("2026-10-10T12:00:00Z"),
    });
    expect(primary(exact).observationCount).toBe(2);
  });
  it("paginates every individual observation with accurate untruncated counts and scoped cursors", async () => {
    for (let i = 0; i < 7; i++) await review({}, 3 + i / 10);
    const first = await service.trends(actor, {
      ...filters(),
      aggregation: "INDIVIDUAL",
      limit: 3,
    });
    expect(primary(first).observationCount).toBe(7);
    expect(first.reviews).toHaveLength(3);
    const next = await service.trends(actor, {
      ...filters(),
      aggregation: "INDIVIDUAL",
      limit: 3,
      cursor: first.nextCursor!,
    });
    const last = await service.trends(actor, {
      ...filters(),
      aggregation: "INDIVIDUAL",
      limit: 3,
      cursor: next.nextCursor!,
    });
    expect(
      new Set(
        [...first.reviews, ...next.reviews, ...last.reviews].map(
          (r) => r.feedbackId,
        ),
      ).size,
    ).toBe(7);
    expect(last.nextCursor).toBeNull();
    await expect(
      service.trends(other, {
        ...filters(),
        aggregation: "INDIVIDUAL",
        cursor: first.nextCursor!,
      }),
    ).rejects.toThrow("cursor");
  });
  it("does not mutate statuses, rating history, permissions, jobs or AI context", async () => {
    await review({ status: "PENDING" });
    await review({ status: "REJECTED" });
    const snapshot = async () => ({
      feedback: await db.feedback.findMany({
        where: { recipientId: actor },
        orderBy: { id: "asc" },
        include: { ratings: true },
      }),
      events: await db.playerInternalRatingEvent.count({
        where: { userId: actor },
      }),
      jobs: await db.feedbackAnalysisJob.count({
        where: { feedback: { recipientId: actor } },
      }),
      observations: await db.feedbackObservation.count({
        where: { job: { feedback: { recipientId: actor } } },
      }),
    });
    const old = await snapshot();
    await service.trends(actor, filters());
    await service.trends(actor, { ...filters(), compareApprovedVsAll: true });
    expect(await snapshot()).toEqual(old);
  });
  it("preserves win/loss/tie handling and excludes unconfirmed, cancelled and incomplete matches", async () => {
    async function match(
      a: number | null,
      b: number | null,
      status: any = "COMPLETED",
      participation: any = "ACCEPTED",
    ) {
      const m = await db.match.create({
        data: {
          createdById: actor,
          sportId,
          status,
          playedAt: new Date("2026-10-12T13:00:00Z"),
          teams: {
            create: [
              { teamNumber: 1, score: a },
              { teamNumber: 2, score: b },
            ],
          },
        },
        include: { teams: true },
      });
      await db.matchParticipant.create({
        data: {
          matchId: m.id,
          userId: actor,
          teamId: m.teams.find((t) => t.teamNumber === 1)!.id,
          status: participation,
          invitedById: participation === "PENDING" ? other : null,
        },
      });
    }
    await match(21, 18);
    await match(18, 21);
    await match(21, 21);
    await match(21, null);
    await match(21, 18, "CANCELLED");
    await match(21, 18, "COMPLETED", "PENDING");
    const r = await service.trends(actor, { ...filters(), metric: "WIN_RATE" });
    expect(r.wins).toMatchObject([
      {
        date: "2026-10-12",
        wins: 1,
        losses: 1,
        ties: 1,
        scoredMatches: 2,
        winRate: 50,
      },
    ]);
    expect(r.points).toEqual([]);
  });
  it("requires authentication and never accepts another recipient in the GraphQL trends operation", async () => {
    await review();
    const saved = process.env.DATABASE_URL;
    process.env.DATABASE_URL = url;
    const { Test } = await import("@nestjs/testing"),
      { AppModule } = await import("../../src/app.module"),
      { PrismaService } = await import("../../src/prisma/prisma.service"),
      { GraphQLSchemaHost } = await import("@nestjs/graphql"),
      { graphql } = await import("graphql");
    const module = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PrismaService)
        .useValue(db)
        .compile(),
      app = module.createNestApplication();
    app.useGlobalPipes(createValidationPipe());
    try {
      await app.init();
      const schema = module.get(GraphQLSchemaHost).schema;
      const run = (user?: string) =>
        graphql({
          schema,
          source:
            "query($filters:PerformanceTrendInput!){myPerformanceTrends(filters:$filters){summaries{reviewCount}}}",
          variableValues: {
            filters: {
              ...filters(),
              from: from.toISOString(),
              before: before.toISOString(),
            },
          },
          contextValue: {
            req: {
              headers: user
                ? { authorization: `Bearer ${clerkToken(user)}` }
                : {},
              ip: "127.0.0.1",
            },
            res: { header: () => {}, setHeader: () => {} },
          },
        });
      expect((await run()).errors).toBeDefined();
      expect((await run(other)).data?.myPerformanceTrends).toMatchObject({
        summaries: [{ reviewCount: 0 }, { reviewCount: 0 }, { reviewCount: 0 }],
      });
      expect((await run(actor)).errors).toBeUndefined();
    } finally {
      await app.close();
      if (saved) process.env.DATABASE_URL = saved;
      else delete process.env.DATABASE_URL;
    }
  });
  it("accepts the exact frontend Overview and Trends requests over HTTP with production validation", async () => {
    await review({}, 4);
    await review({ status: "PENDING" }, 3);
    await review({ status: "REJECTED" }, 2);
    const saved = process.env.DATABASE_URL;
    process.env.DATABASE_URL = url;
    const { Test } = await import("@nestjs/testing"),
      { AppModule } = await import("../../src/app.module"),
      { PrismaService } = await import("../../src/prisma/prisma.service");
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(db)
      .compile();
    const app = module.createNestApplication();
    app.useGlobalPipes(createValidationPipe());
    const source = readFileSync(
      "frontend/src/lib/performance-trends.ts",
      "utf8",
    ).match(/export const TRENDS_QUERY\s*=\s*`([^`]+)`/)![1];
    try {
      await app.listen(0, "127.0.0.1");
      const address = app.getHttpServer().address() as { port: number };
      const run = async (
        filtersValue: Record<string, unknown> | null | undefined,
        user: string | undefined = actor,
      ) => {
        const response = await fetch(
          `http://127.0.0.1:${address.port}/graphql`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(user ? { Authorization: `Bearer ${clerkToken(user)}` } : {}),
            },
            body: JSON.stringify({
              query: source,
              variables:
                filtersValue === undefined ? {} : { filters: filtersValue },
            }),
          },
        );
        return response.json() as Promise<any>;
      };
      const fixed = {
        ...filters(),
        from: from.toISOString(),
        before: before.toISOString(),
      };
      const cases = [
        {
          metric: "SKILL_RATINGS",
          period: "1M",
          feedbackSource: "ALL_RECEIVED",
          timeZone: "America/New_York",
        },
        {
          metric: "WIN_RATE",
          period: "ALL",
          feedbackSource: "ALL_RECEIVED",
          timeZone: "America/New_York",
        },
        {
          ...fixed,
          feedbackSource: "ALL_RECEIVED",
          aggregation: "DAILY_AVERAGE",
          compareApprovedVsAll: false,
          rollingDays: 7,
          cursor: null,
          limit: 100,
        },
        { ...fixed, feedbackSource: "APPROVED_ONLY" },
        { ...fixed, feedbackSource: "CUSTOM", feedbackStatuses: ["PENDING"] },
        {
          ...fixed,
          feedbackSource: "CUSTOM",
          feedbackStatuses: [],
          skillCategories: [],
        },
        {
          ...fixed,
          skillCategories: [skillId, secondSkill],
          compareApprovedVsAll: true,
        },
        { ...fixed, aggregation: "ROLLING_AVERAGE", rollingDays: 7 },
        { ...fixed, aggregation: "ROLLING_AVERAGE", rollingDays: 30 },
        { ...fixed, metric: "WIN_RATE" },
        { from: null, before: null, cursor: null },
        ...["1W", "1M", "3M", "YTD", "1Y", "ALL"].map((period) => ({ period })),
      ];
      for (const input of cases) {
        const response = await run(input);
        expect(response.errors).toBeUndefined();
        expect(response.data.myPerformanceTrends).toBeDefined();
      }
      expect((await run(fixed)).data.myPerformanceTrends).toMatchObject({
        feedbackSource: "ALL_RECEIVED",
        summaries: expect.arrayContaining([
          {
            dataset: "SELECTED",
            average: 3,
            reviewCount: 3,
            observationCount: 3,
          },
        ]),
      });
      expect(
        (await run({ ...fixed, feedbackSource: "APPROVED_ONLY" })).data
          .myPerformanceTrends.summaries[0].reviewCount,
      ).toBe(1);
      expect(
        (
          await run({
            ...fixed,
            feedbackSource: "CUSTOM",
            feedbackStatuses: ["PENDING"],
          })
        ).data.myPerformanceTrends.summaries[0].reviewCount,
      ).toBe(1);
      const pageFilters = { ...fixed, aggregation: "INDIVIDUAL", limit: 1 };
      const first = (await run(pageFilters)).data.myPerformanceTrends;
      expect(first.reviews).toHaveLength(1);
      expect(first.nextCursor).toBeTruthy();
      const nextResponse = await run({
        ...pageFilters,
        from: first.from,
        before: first.before,
        cursor: first.nextCursor,
      });
      expect(nextResponse.errors).toBeUndefined();
      expect(
        nextResponse.data.myPerformanceTrends.reviews[0].feedbackId,
      ).not.toBe(first.reviews[0].feedbackId);
      for (const bad of [
        { metric: "INVALID" },
        { feedbackStatuses: ["DELETED"] },
        { limit: 0 },
        { timeZone: "Invalid/Zone" },
        { recipientId: other },
        { unexpected: true },
      ])
        expect((await run(bad)).errors).toBeDefined();
      expect(
        (await run(fixed, other)).data.myPerformanceTrends.summaries[0]
          .reviewCount,
      ).toBe(0);
      const anonymous = await fetch(
        `http://127.0.0.1:${address.port}/graphql`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query: source,
            variables: { filters: fixed },
          }),
        },
      );
      expect(((await anonymous.json()) as any).errors).toBeDefined();
      const noArgument = await fetch(
        `http://127.0.0.1:${address.port}/graphql`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${clerkToken(actor)}`,
          },
          body: JSON.stringify({
            query: "query { myPerformanceTrends { feedbackSource } }",
          }),
        },
      );
      const noArg = (await noArgument.json()) as any;
      expect(noArg.errors).toBeUndefined();
      expect(noArg.data.myPerformanceTrends.feedbackSource).toBe(
        "ALL_RECEIVED",
      );
      const nullable = await fetch(`http://127.0.0.1:${address.port}/graphql`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${clerkToken(actor)}`,
        },
        body: JSON.stringify({
          query:
            "query { myPerformanceTrends(filters:null) { feedbackSource } }",
        }),
      });
      expect(
        ((await nullable.json()) as any).data.myPerformanceTrends
          .feedbackSource,
      ).toBe("ALL_RECEIVED");
    } finally {
      await app.close();
      if (saved) process.env.DATABASE_URL = saved;
      else delete process.env.DATABASE_URL;
    }
  });
});
