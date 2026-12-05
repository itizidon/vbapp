import { TestDatabase, createFixtureUser } from "../helpers/clerk-fixtures";
import { ClerkUserService } from "../../src/auth/clerk/users";
import { SelfAssessmentsService } from "../../src/self-assessments/self-assessments.service";
import { FeedbackService } from "../../src/feedback/feedback.service";
import { JwtService } from "@nestjs/jwt";
import {
  fixtureId,
  seedFeedbackDemo,
  SKILLS,
} from "../../prisma/seed-feedback-demo";
const url = process.env.TEST_DATABASE_URL;
(url ? describe : describe.skip)("local feedback demo fixture", () => {
  let db: TestDatabase,
    users: ClerkUserService,
    player: string,
    reviewers: string[];
  beforeAll(async () => {
    db = new TestDatabase({ datasources: { db: { url } } });
    users = new ClerkUserService(db as never);
    const sport = await db.sport.findUniqueOrThrow({
      where: { slug: "beach-volleyball" },
      include: { skills: { where: { active: true, slug: { in: SKILLS } } } },
    });
    player = createFixtureUser().id;
    reviewers = [createFixtureUser().id, createFixtureUser().id];
    const assessments = new SelfAssessmentsService(db as never, users);
    for (const id of [player, ...reviewers])
      await assessments.onboard(id, {
        birthDate: "1998-06-15",
        heightInches: 71,
        sportId: sport.id,
        overallLevel: "BB",
        ratings: sport.skills.map((s) => ({ skillId: s.id, rating: 3 })),
      });
  });
  afterAll(async () => db?.$disconnect());
  it("creates the full mixed fixture and resumes without overwriting user approval decisions", async () => {
    const result = await seedFeedbackDemo(
      db as never,
      users,
      player,
      reviewers,
      80,
    );
    expect(result).toEqual({ created: 80, skipped: 0, totalRequested: 80 });
    const ids = Array.from({ length: 80 }, (_, i) =>
      fixtureId(player, `feedback:${i}`),
    );
    const rows = await db.feedback.findMany({
      where: { id: { in: ids } },
      include: { ratings: true, associatedMatches: true },
    });
    expect(rows).toHaveLength(80);
    expect(rows.every((r) => r.ratings.length === 5)).toBe(true);
    expect(rows.filter((r) => r.reviewerId === null)).toHaveLength(10);
    expect(
      rows.filter((r) => r.status === "PENDING" && r.reviewerId === player),
    ).toHaveLength(10);
    expect(
      rows.filter(
        (r) =>
          r.status === "PUBLISHED" &&
          r.approvalRequired &&
          r.approvedById === player,
      ),
    ).toHaveLength(10);
    expect(
      rows.filter((r) => r.status === "REJECTED" && r.rejectedById === player),
    ).toHaveLength(10);
    expect(
      rows.some((r) => r.matchId === null && r.associatedMatches.length === 2),
    ).toBe(true);
    expect(
      rows.every(
        (r) =>
          !r.privateAnalyticsAllowed &&
          !r.privateCoachingAllowed &&
          !r.publicAnalyticsAllowed &&
          !r.pendingAiAllowed,
      ),
    ).toBe(true);
    expect(
      await db.feedbackRating.count({
        where: { feedbackId: { in: ids }, rating: { gt: 3, lt: 4 } },
      }),
    ).toBeGreaterThan(0);
    const service = new FeedbackService(
      db as never,
      new JwtService({ secret: process.env.GUEST_CAPABILITY_SECRET }),
      undefined,
      undefined,
      users,
    );
    const pending = await service.approvals(player);
    expect(pending.totalCount).toBe(10);
    const pendingId = fixtureId(player, "feedback:5");
    await service.decide(player, pendingId, true);
    expect((await service.approvals(player)).totalCount).toBe(9);
    expect(
      await seedFeedbackDemo(db as never, users, player, reviewers, 80),
    ).toEqual({ created: 0, skipped: 80, totalRequested: 80 });
    expect(
      (await db.feedback.findUniqueOrThrow({ where: { id: pendingId } }))
        .status,
    ).toBe("PUBLISHED");
    const second = fixtureId(player, "feedback:13");
    await service.decide(player, second, false, "Sample rejection");
    expect(
      (await db.feedback.findUniqueOrThrow({ where: { id: second } })).status,
    ).toBe("REJECTED");
  }, 120000);
});
