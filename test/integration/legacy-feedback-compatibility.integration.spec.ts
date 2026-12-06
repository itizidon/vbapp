import { JwtService } from "@nestjs/jwt";
import { Prisma, FeedbackStatus } from "@prisma/client";
import { graphql, GraphQLSchema } from "graphql";
import { TestDatabase, createFixtureUser, clerkToken } from "../helpers/clerk-fixtures";
import { FeedbackService } from "../../src/feedback/feedback.service";
import { FeedbackPrivacyPolicyService } from "../../src/privacy/policy";
import { FeedbackPrivacyPreferencesService } from "../../src/privacy/service";
import { ClerkUserService } from "../../src/auth/clerk/users";
import { feedbackTrust, isEligibleForInternalRating } from "../../src/feedback/eligibility";

const url = process.env.TEST_DATABASE_URL;
(url ? describe : describe.skip)("historical feedback production compatibility", () => {
  let db: TestDatabase, service: FeedbackService, policy: FeedbackPrivacyPolicyService,
    settings: FeedbackPrivacyPreferencesService, recipient: string, author: string,
    outsider: string, sportId: string, skillId: string, matchId: string;
  const submittedAt = new Date("2026-11-07T14:15:00.000Z");
  beforeAll(async () => {
    db = new TestDatabase({ datasources: { db: { url } } });
    const users = new ClerkUserService(db as never);
    service = new FeedbackService(db as never, new JwtService({ secret: "legacy-compatibility-tests-only" }));
    policy = new FeedbackPrivacyPolicyService(db, users);
    settings = new FeedbackPrivacyPreferencesService(db as never, users);
    sportId = (await db.sport.findUniqueOrThrow({ where: { slug: "beach-volleyball" } })).id;
    skillId = (await db.skill.findUniqueOrThrow({ where: { sportId_slug: { sportId, slug: "passing" } } })).id;
  });
  beforeEach(async () => {
    [recipient, author, outsider] = Array.from({ length: 3 }, () => createFixtureUser().id);
    matchId = (await db.match.create({ data: {
      createdById: recipient, sportId, playedAt: submittedAt, status: "COMPLETED",
      participants: { create: [{ userId: recipient, status: "ACCEPTED" }, { userId: author, status: "ACCEPTED" }] },
    } })).id;
  });
  afterAll(() => db.$disconnect());
  const legacy = (extra: Partial<Prisma.FeedbackUncheckedCreateInput> = {}) => db.feedback.create({ data: {
    recipientId: recipient, sportId, matchId, reviewerId: null, guestName: "Guest reviewer",
    status: "PUBLISHED", submittedAt, createdAt: submittedAt, updatedAt: submittedAt,
    overallComment: "Keep your passing platform steady.", analyticsAllowed: true, evidenceAllowed: true,
    ...extra, ratings: { create: { skillId, rating: 4.2, comment: "Good platform angle." } },
  }, include: { ratings: true, analysisJob: true } });
  const historicalGrant = {
    privateAnalyticsAllowed: true, privateCoachingAllowed: true,
    privateAnalyticsConsentAt: submittedAt, privateCoachingConsentAt: submittedAt,
    privacyNoticeVersion: "feedback-privacy-v1",
  };
  const source = (id: string) => db.feedback.findUniqueOrThrow({ where: { id }, include: { ratings: true, associatedMatches: true } });

  it.each(["Sam", "Anonymous", "Registered-looking nickname", "Guest reviewer"])("keeps legacy guest %s private and readable without new metadata", async (guestName) => {
    const f = await legacy({ guestName });
    expect(f.guestSubmissionAuthorization).toBeNull();
    expect(feedbackTrust(f)).toBe("UNVERIFIED_GUEST");
    const before = await source(f.id);
    const detail = await service.get(recipient, f.id);
    expect(detail).toMatchObject({ id: f.id, guestName, reviewerId: null, status: "PUBLISHED", matchId });
    expect(detail.ratings[0].rating.toNumber()).toBe(4.2);
    expect((await service.received(recipient)).map(r => r.id)).toContain(f.id);
    await expect(service.get(outsider, f.id)).rejects.toThrow();
    expect((await policy.canAnalyzeFeedback(f)).eligible).toBe(false);
    expect(await policy.canDisplayFeedbackToViewer(f, author, matchId)).toBe(false);
    expect(await source(f.id)).toEqual(before);
  });

  it.each(["PUBLISHED", "PENDING", "REJECTED", "HIDDEN", "DELETED"] as FeedbackStatus[])("does not rewrite legacy %s source records when checking current policy", async (status) => {
    const f = await legacy({ status, ...historicalGrant });
    const before = await source(f.id);
    await settings.update(recipient, { allowAiAnalysisOfReceivedFeedback: true, showApprovedFeedback: true });
    await service.get(recipient, f.id);
    expect((await policy.canAnalyzeFeedback(f)).eligible).toBe(status === "PUBLISHED");
    expect(await policy.canDisplayFeedbackToViewer(f, author, matchId)).toBe(false);
    expect(await source(f.id)).toEqual(before);
  });

  it.each(["none", "analytics-only", "coaching-without-timestamp", "wrong-notice", "aggregate-only", "valid"])("honors only the historical purpose grant: %s", async (kind) => {
    const extra: Partial<Prisma.FeedbackUncheckedCreateInput> = kind === "valid" ? historicalGrant
      : kind === "analytics-only" ? { ...historicalGrant, privateCoachingAllowed: false }
      : kind === "coaching-without-timestamp" ? { ...historicalGrant, privateCoachingConsentAt: null }
      : kind === "wrong-notice" ? { ...historicalGrant, privacyNoticeVersion: "unknown-notice" }
      : kind === "aggregate-only" ? { publicAnalyticsAllowed: true, publicConsentAt: submittedAt, publicConsentVersion: "feedback-privacy-v1" } : {};
    const f = await legacy(extra), before = await source(f.id);
    await settings.update(recipient, { allowAiAnalysisOfReceivedFeedback: true, showApprovedFeedback: true });
    expect((await policy.canAnalyzeFeedback(f)).eligible).toBe(kind === "valid");
    // Aggregate/extraction permission is not comment-display permission.
    expect(await policy.canDisplayFeedbackToViewer(f, author, matchId)).toBe(false);
    await settings.update(recipient, { allowAiAnalysisOfReceivedFeedback: false });
    expect((await policy.canAnalyzeFeedback(f)).eligible).toBe(false);
    expect(await source(f.id)).toEqual(before);
  });

  it("uses the stored registered relationship and legacy self-approval for rating eligibility without new disclosure", async () => {
    const f = await legacy({ reviewerId: author, guestName: null, submittedById: author, ...historicalGrant });
    expect(f.approvedAt).toBeNull();
    expect(f.guestSubmissionAuthorization).toBeNull();
    expect(feedbackTrust(f)).toBe("VERIFIED_APPROVED");
    expect(isEligibleForInternalRating(f)).toBe(true);
    const [r] = await db.$queryRaw<{ eligible: boolean }[]>`SELECT feedback_internal_rating_eligible(f) AS eligible FROM "Feedback" f WHERE id=${f.id}::uuid`;
    expect(r.eligible).toBe(true);
    expect((await service.submitted(author)).map(r => r.id)).toContain(f.id);
    expect((await policy.canAnalyzeFeedback(f)).eligible).toBe(false);
    expect(isEligibleForInternalRating(await source(f.id))).toBe(true);
  });

  it("preserves the original access restrictions and status of an old assigned pending review", async () => {
    const f = await legacy({reviewerId:author,guestName:null,status:"PENDING",approvalRequired:true,submittedById:outsider});
    const before = await source(f.id);
    expect((await service.get(author,f.id)).status).toBe("PENDING");
    await expect(service.get(recipient,f.id)).rejects.toThrow();
    expect(isEligibleForInternalRating(f)).toBe(false);
    expect(await source(f.id)).toEqual(before);
  });

  it("retains combined match associations without inventing guest authorization", async () => {
    const f = await legacy({ matchId: null });
    await db.feedbackMatch.create({ data: { feedbackId: f.id, matchId } });
    const before = await source(f.id);
    const detail = await service.get(recipient, f.id);
    expect(detail.associatedMatches.map(m => m.match.id)).toEqual([matchId]);
    expect((await service.received(recipient, undefined, true, undefined, undefined, matchId)).map(r => r.id)).toContain(f.id);
    expect(await source(f.id)).toEqual(before);
  });

  it("serializes historical records through authenticated GraphQL without new metadata or disclosure fields", async () => {
    const saved = { ...process.env };
    process.env.DATABASE_URL = url;
    process.env.NODE_ENV = "test";
    const { Test } = await import("@nestjs/testing");
    const { AppModule } = await import("../../src/app.module");
    const { PrismaService } = await import("../../src/prisma/prisma.service");
    const { GraphQLSchemaHost } = await import("@nestjs/graphql");
    const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(PrismaService).useValue(db).compile();
    const app = module.createNestApplication();
    try {
      await app.init();
      const f = await legacy({ ...historicalGrant });
      const schema: GraphQLSchema = module.get(GraphQLSchemaHost).schema;
      const run = (actor: string, query: string) => graphql({ schema, source: query, variableValues: { id: f.id },
        contextValue: { req: { headers: { authorization: `Bearer ${clerkToken(actor)}` }, ip: "127.0.0.1" }, res: { header: () => {}, setHeader: () => {} } } });
      const query = "query($id:ID!){feedback(id:$id){id reviewerId guestName status canApproveGuestCommentSharing analyticsAllowed evidenceAllowed privateAnalyticsAllowed privateCoachingAllowed ratings{rating comment} matches{id}}}";
      const response = await run(recipient, query);
      expect(response.errors).toBeUndefined();
      expect(response.data?.feedback).toMatchObject({ id: f.id, reviewerId: null, guestName: "Guest reviewer", canApproveGuestCommentSharing: false, ratings: [{ rating: 4.2 }], matches: [{ id: matchId }] });
      expect((await run(outsider, query)).errors).toBeDefined();
      expect((await run(recipient, "query($id:ID!){feedback(id:$id){id guestSubmissionAuthorization}}")).errors).toBeDefined();
    } finally {
      await app.close();
      // The app closes its overridden Prisma provider; later tests can reconnect.
      for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
      Object.assign(process.env, saved);
    }
  });
});
