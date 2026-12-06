import {
  TestDatabase,
  createFixtureUser,
  clerkToken,
} from "../helpers/clerk-fixtures";
import { FeedbackService } from "../../src/feedback/feedback.service";
import { SelfAssessmentsService } from "../../src/self-assessments/self-assessments.service";
import { JwtService } from "@nestjs/jwt";
import { FeedbackReviewMode } from "@prisma/client";
import { randomUUID } from "node:crypto";
const url = process.env.TEST_DATABASE_URL;
(url ? describe : describe.skip)("logical match feedback identity", () => {
  let db: TestDatabase,
    s: FeedbackService,
    a: string,
    b: string,
    c: string,
    d: string,
    sportId: string,
    skills: string[],
    games: string[];
  const ratings = () =>
    skills.map((skillId) => ({
      skillId,
      rating: 4,
      comment: "Steady platform",
    }));
  beforeAll(async () => {
    db = new TestDatabase({ datasources: { db: { url } } });
    s = new FeedbackService(
      db as never,
      new JwtService({ secret: "match-identity-fixture-only" }),
    );
    const sport = await db.sport.findUniqueOrThrow({
      where: { slug: "beach-volleyball" },
      include: { skills: { where: { active: true } } },
    });
    sportId = sport.id;
    skills = sport.skills.map((r) => r.id);
  });
  beforeEach(async () => {
    [a, b, c, d] = Array.from({ length: 4 }, () => createFixtureUser().id);
    const self = new SelfAssessmentsService(db as never);
    for (const id of [a, b, c, d])
      await self.create(id, {
        sportId,
        overallLevel: "B",
        ratings: skills.map((skillId) => ({ skillId, rating: 3 })),
      });
    games = [];
    for (let i = 0; i < 3; i++)
      games.push(
        (
          await db.match.create({
            data: {
              createdById: b,
              sportId,
              playedAt: new Date(Date.now() - 86400000),
              status: "COMPLETED",
              participants: {
                create: [a, b, c, d].map((userId) => ({
                  userId,
                  status: "ACCEPTED",
                })),
              },
            },
          })
        ).id,
      );
  });
  afterAll(() => db.$disconnect());
  const submit = (
    actor = a,
    recipient = b,
    matchId: string | undefined = games[0],
  ) =>
    s.submit(actor, {
      recipientId: recipient,
      sportId,
      matchId,
      ratings: ratings(),
    });
  const pending = () =>
    s.submit(d, {
      recipientId: b,
      sportId,
      matchId: games[0],
      assignedReviewerId: a,
      ratings: ratings(),
    });
  async function request(ids: string[], extra: any = {}, actor = a) {
    const link = await s.invite(
      b,
      b,
      sportId,
      undefined,
      extra.assignedReviewerId,
      ids,
      FeedbackReviewMode.COMBINED_MATCHES,
    );
    return {
      link,
      input: {
        token: link.token,
        submissionId: randomUUID(),
        asGuest: false,
        reviews: [{ ratings: ratings() }],
        ...extra,
      },
      actor,
    };
  }
  const applyCount = (feedbackId: string) =>
    db.playerInternalRatingEvent.count({
      where: { feedbackId, type: "FEEDBACK_APPLIED" },
    });
  it("blocks the same pair/match, but allows another recipient, reviewer and match", async () => {
    const first = await submit();
    await expect(submit()).rejects.toThrow("already submitted");
    expect((await submit(a, c)).id).not.toBe(first.id);
    expect((await submit(c, b)).id).not.toBe(first.id);
    expect((await submit(a, b, games[1])).id).not.toBe(first.id);
    expect(await applyCount(first.id)).toBe(skills.length);
  });
  it.each(["PENDING", "PUBLISHED", "REJECTED", "HIDDEN", "DELETED"] as const)(
    "reserves identity through %s",
    async (status) => {
      const f = await pending();
      if (status === "PUBLISHED") await s.decide(a, f.id, true);
      else if (status === "REJECTED") await s.decide(a, f.id, false);
      else if (status !== "PENDING")
        await db.feedback.update({ where: { id: f.id }, data: { status } });
      await expect(submit()).rejects.toThrow();
      expect(
        await db.feedback.count({
          where: { reviewerId: a, recipientId: b, matchId: games[0] },
        }),
      ).toBe(1);
    },
  );
  it("concurrent API and direct database inserts cannot create a second identity", async () => {
    const results = await Promise.allSettled([submit(), submit()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const f = await db.feedback.findFirstOrThrow({
      where: { reviewerId: a, recipientId: b, matchId: games[0] },
    });
    expect(await applyCount(f.id)).toBe(skills.length);
    const data = {
      reviewerId: a,
      recipientId: b,
      sportId,
      matchId: games[1],
      status: "PENDING" as const,
      approvalRequired: true,
      submittedById: d,
      submittedAt: new Date(),
    };
    const direct = await Promise.allSettled([
      db.feedback.create({ data }),
      db.feedback.create({ data }),
    ]);
    expect(direct.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
  it("translates a database race after a stale single or combined preflight into an authorized conflict", async () => {
    const first = await submit();
    const spy = jest
      .spyOn(db.feedbackMatchClaim, "findMany")
      .mockResolvedValueOnce([]);
    try {
      await submit();
      throw Error("Expected conflict");
    } catch (error: any) {
      expect(error.getResponse()).toMatchObject({
        code: "MATCH_FEEDBACK_EXISTS",
        conflicts: [{ matchId: games[0], feedbackId: first.id, canView: true }],
      });
    } finally {
      spy.mockRestore();
    }
    const r = await request([games[0], games[1]]);
    const combined = jest
      .spyOn(db.feedbackMatchClaim, "findMany")
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    try {
      await s.submitRequest(r.input, a);
      throw Error("Expected conflict");
    } catch (error: any) {
      expect(error.getResponse()).toMatchObject({
        code: "MATCH_FEEDBACK_EXISTS",
      });
    } finally {
      combined.mockRestore();
    }
    expect(
      await db.feedbackMatchClaim.count({
        where: {
          reviewerKey: `registered:${a}`,
          recipientId: b,
          matchId: games[1],
        },
      }),
    ).toBe(0);
  });
  it("editing an existing review keeps one identity and does not duplicate its rating application", async () => {
    const f = await submit(),
      before = await applyCount(f.id);
    await s.update(a, {
      id: f.id,
      overallComment: "Updated comment",
      ratings: ratings(),
    });
    await s.update(a, {
      id: f.id,
      overallComment: "Updated again",
      ratings: ratings(),
    });
    expect(await applyCount(f.id)).toBe(before);
    expect(
      await db.feedbackMatchClaim.count({
        where: {
          reviewerKey: `registered:${a}`,
          recipientId: b,
          matchId: games[0],
        },
      }),
    ).toBe(1);
    await expect(submit()).rejects.toThrow();
  });
  it("soft deletion and retention deletion do not release the reserved match", async () => {
    const f = await submit();
    await s.delete(a, f.id);
    await expect(submit()).rejects.toThrow();
    const p = await s.submit(d, {
      recipientId: b,
      sportId,
      matchId: games[1],
      assignedReviewerId: a,
      ratings: ratings(),
    });
    await db.feedback.delete({ where: { id: p.id } });
    await expect(submit(a, b, games[1])).rejects.toThrow();
    expect((await s.conflicts(a, b, [games[1]]))[0]).toMatchObject({
      canView: false,
      feedbackId: null,
    });
  });
  it("general reviews and general approvals remain repeatable with no match claims", async () => {
    const input = { recipientId: b, sportId, ratings: ratings() };
    const first = await s.submit(a, input),
      second = await s.submit(a, input);
    expect(first.id).not.toBe(second.id);
    expect(second.createdAt.getTime()).toBeGreaterThanOrEqual(
      first.createdAt.getTime(),
    );
    expect(first.matchId).toBeNull();
    expect(first.associatedMatches).toEqual([]);
    expect(
      await db.feedbackMatchClaim.count({
        where: { reviewerKey: `registered:${a}`, recipientId: b },
      }),
    ).toBe(0);
    const p1 = await s.submit(d, { ...input, assignedReviewerId: a }),
      p2 = await s.submit(d, { ...input, assignedReviewerId: a });
    expect((await s.decide(a, p1.id, true)).status).toBe("PUBLISHED");
    expect((await s.decide(a, p2.id, true)).status).toBe("PUBLISHED");
    expect(
      await db.internalRatingContribution.count({
        where: { feedbackId: { in: [p1.id, p2.id] }, published: true },
      }),
    ).toBe(skills.length * 2);
    // The existing per-reviewer daily influence cap still applies to repeat general reviews.
    expect(await applyCount(first.id)).toBe(skills.length);
    expect(await applyCount(p1.id)).toBe(0);
    expect(await applyCount(p2.id)).toBe(0);
  });
  it("combined reviews reserve every match and reject overlaps atomically", async () => {
    const r = await request([games[0], games[1]]),
      rows = await s.submitRequest(r.input, r.actor);
    expect(rows).toHaveLength(1);
    expect(rows[0].associatedMatches).toHaveLength(2);
    expect(await applyCount(rows[0].id)).toBe(skills.length);
    await expect(submit()).rejects.toThrow();
    const overlap = await request([games[1], games[2]]);
    const before = await db.feedback.count({ where: { recipientId: b } }),
      batches = await db.feedbackSubmission.count();
    await expect(s.submitRequest(overlap.input, a)).rejects.toThrow();
    expect(await db.feedback.count({ where: { recipientId: b } })).toBe(before);
    expect(await db.feedbackSubmission.count()).toBe(batches);
    await submit(a, b, games[2]);
  });
  it("an explicitly selected nonconflicting subset can still be approved as one combined review", async () => {
    await submit();
    const r = await request(
      [games[0], games[1]],
      { asGuest: true, assignedReviewerId: a, selectedMatchIds: [games[1]] },
      d,
    );
    const [f] = await s.submitRequest(r.input, d);
    expect(f.associatedMatches.map((m) => m.matchId)).toEqual([games[1]]);
    expect((await s.decide(a, f.id, true)).status).toBe("PUBLISHED");
    await expect(
      s.submitRequest(
        {
          ...r.input,
          submissionId: randomUUID(),
          selectedMatchIds: [games[2]],
        },
        d,
      ),
    ).rejects.toThrow("subset");
  });
  it("raw combined association conflicts roll back the entire write", async () => {
    await submit();
    const before = await db.feedback.count({ where: { recipientId: b } });
    await expect(
      db.$transaction(async (tx) => {
        const f = await tx.feedback.create({
          data: {
            recipientId: b,
            reviewerId: a,
            submittedById: a,
            submittedAt: new Date(),
            sportId,
            status: "PUBLISHED",
          },
        });
        await tx.feedbackMatch.createMany({
          data: [games[2], games[0]].map((matchId) => ({
            feedbackId: f.id,
            matchId,
          })),
        });
      }),
    ).rejects.toThrow();
    expect(await db.feedback.count({ where: { recipientId: b } })).toBe(before);
    expect(
      await db.feedbackMatchClaim.count({
        where: {
          reviewerKey: `registered:${a}`,
          recipientId: b,
          matchId: games[2],
        },
      }),
    ).toBe(0);
  });
  it("guest nicknames and shared QR links do not become a verified identity", async () => {
    const link = await s.invite(b, b, sportId, games[0]);
    const input = {
      token: link.token,
      recipientId: b,
      sportId,
      matchId: games[0],
      guestName: "Guest",
      ratings: ratings(),
    };
    const first = await s.submitGuest(input),
      second = await s.submitGuest(input);
    expect(first.id).not.toBe(second.id);
    expect(first.reviewerId).toBeNull();
    expect(await applyCount(first.id)).toBe(0);
  });
  it("a signed guest handoff session is single-use per match, without preventing a new independent handoff", async () => {
    const root = await request([games[0], games[1]], { asGuest: true });
    const rootRows = await s.submitRequest(root.input);
    const session = await s.startGuestReviewSession(
      root.link.token,
      root.input.submissionId,
    );
    const guest = {
      ...root.input,
      token: session.token,
      submissionId: randomUUID(),
    };
    const rows = await s.submitRequest(guest);
    expect(await s.submitRequest(guest)).toHaveLength(1);
    await expect(
      s.submitRequest({ ...guest, submissionId: randomUUID() }),
    ).rejects.toThrow("guest review session");
    const next = await s.startGuestReviewSession(
      session.token,
      guest.submissionId,
    );
    expect(
      await s.submitRequest({
        ...guest,
        token: next.token,
        submissionId: randomUUID(),
      }),
    ).toHaveLength(1);
  });
  it("Received/Given use authenticated relationships, correct counts, names, privacy and match scope", async () => {
    const received = await submit(),
      given = await submit(b, c),
      otherMatch = await submit(c, b, games[1]);
    await s.submit(d, {
      recipientId: b,
      assignedReviewerId: c,
      sportId,
      matchId: games[0],
      ratings: ratings(),
    });
    await s.submit(d, {
      recipientId: a,
      assignedReviewerId: b,
      sportId,
      matchId: games[0],
      ratings: ratings(),
    });
    await db.feedback.create({
      data: {
        recipientId: c,
        reviewerId: null,
        guestName: "same as logged-in",
        submittedById: b,
        sportId,
        matchId: games[0],
        status: "PUBLISHED",
        submittedAt: new Date(),
      },
    });
    const r = await s.personalMatchPage(b, games[0], "RECEIVED"),
      g = await s.personalMatchPage(b, games[0], "GIVEN");
    expect(r.items.map((f) => f.id)).toEqual([received.id]);
    expect(r.totalCount).toBe(1);
    expect(g.items.map((f) => f.id)).toEqual([given.id]);
    expect(g.totalCount).toBe(1);
    expect(g.items[0].recipientUsername).toBeTruthy();
    expect(r.items.some((f) => f.id === otherMatch.id)).toBe(false);
    expect((await s.personalMatchPage(d, games[0], "GIVEN")).items).toEqual([]);
  });
  it("legacy verified authored reviews remain Given even without newer author metadata", async () => {
    const old = await db.feedback.create({
      data: {
        recipientId: b,
        reviewerId: a,
        sportId,
        matchId: games[0],
        status: "PUBLISHED",
        approvalRequired: false,
      },
    });
    expect(
      (await s.personalMatchPage(a, games[0], "GIVEN")).items.map((f) => f.id),
    ).toEqual([old.id]);
  });
  it("private match pagination has accurate totals and rejects foreign cursors", async () => {
    for (let i = 0; i < 12; i++)
      await db.feedback.create({
        data: {
          recipientId: b,
          guestName: "Guest",
          sportId,
          matchId: games[0],
          submittedAt: new Date(),
        },
      });
    const first = await s.personalMatchPage(b, games[0], "RECEIVED");
    expect(first.totalCount).toBe(12);
    expect(first.items).toHaveLength(10);
    const next = await s.personalMatchPage(
      b,
      games[0],
      "RECEIVED",
      first.nextCursor!,
    );
    expect(next.items).toHaveLength(2);
    expect(new Set([...first.items, ...next.items].map((f) => f.id)).size).toBe(
      12,
    );
    await expect(
      s.personalMatchPage(d, games[0], "RECEIVED", first.items[0].id),
    ).rejects.toThrow("cursor");
  });
  it("conflict GraphQL queries expose only the signed-in author and cannot impersonate an arbitrary reviewer", async () => {
    const f = await submit();
    const saved = { ...process.env };
    process.env.DATABASE_URL = url;
    process.env.NODE_ENV = "test";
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
    try {
      await app.init();
      const schema = module.get(GraphQLSchemaHost).schema;
      const run = (actor?: string) =>
        graphql({
          schema,
          source:
            "query($recipient:ID!,$matches:[ID!]!){myMatchFeedbackConflicts(recipientId:$recipient,matchIds:$matches){matchId feedbackId canView}}",
          variableValues: { recipient: b, matches: [games[0]] },
          contextValue: {
            req: {
              headers: actor
                ? { authorization: `Bearer ${clerkToken(actor)}` }
                : {},
              ip: "127.0.0.1",
            },
            res: { header: () => {}, setHeader: () => {} },
          },
        });
      expect((await run()).errors).toBeDefined();
      expect((await run(a)).data?.myMatchFeedbackConflicts).toEqual([
        { matchId: games[0], feedbackId: f.id, canView: true },
      ]);
      expect((await run(d)).data?.myMatchFeedbackConflicts).toEqual([]);
    } finally {
      await app.close();
      for (const key of Object.keys(process.env))
        if (!(key in saved)) delete process.env[key];
      Object.assign(process.env, saved);
    }
  });
});
