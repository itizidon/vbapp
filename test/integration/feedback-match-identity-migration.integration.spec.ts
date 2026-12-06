import { PrismaClient } from "@prisma/client";
import { auditMatchFeedback } from "../../src/feedback/match-identity-audit";
import { mkdtempSync, cpSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
const url = process.env.TEST_FEEDBACK_IDENTITY_MIGRATION_URL;
(url ? describe : describe.skip)(
  "non-destructive canonical feedback identity migration",
  () => {
    it("audits overlapping historical duplicates, preserves all source/rating history and is repeatable", async () => {
      const target = new URL(url!);
      if (
        !["127.0.0.1", "localhost"].includes(target.hostname) ||
        !target.pathname.startsWith("/privacy_rollout_")
      )
        throw Error("An isolated local privacy_rollout_ database is required");
      const root = mkdtempSync(join(tmpdir(), "feedback-identity-migration-")),
        db = new PrismaClient({ datasources: { db: { url } } });
      const deploy = (schema?: string) => {
        const result = spawnSync(
          process.execPath,
          [
            "node_modules/prisma/build/index.js",
            "migrate",
            "deploy",
            ...(schema ? ["--schema", schema] : []),
          ],
          {
            cwd: process.cwd(),
            env: { ...process.env, DATABASE_URL: url },
            encoding: "utf8",
            timeout: 60000,
          },
        );
        if (result.status !== 0)
          throw Error("Disposable migration failed: " + result.stderr);
      };
      try {
        cpSync("prisma/schema.prisma", join(root, "schema.prisma"));
        for (const name of readdirSync("prisma/migrations"))
          if (name !== "20261207000000_feedback_match_identity")
            cpSync(
              join("prisma/migrations", name),
              join(root, "migrations", name),
              { recursive: true },
            );
        deploy(join(root, "schema.prisma"));
        const sport = await db.sport.findUniqueOrThrow({
            where: { slug: "beach-volleyball" },
            include: { skills: true },
          }),
          skill = sport.skills[0].id;
        const a = "user_historical_a",
          b = "user_historical_b";
        const games = [];
        for (let i = 0; i < 2; i++)
          games.push(
            (
              await db.match.create({
                data: {
                  createdById: b,
                  sportId: sport.id,
                  status: "COMPLETED",
                },
              })
            ).id,
          );
        const ids: string[] = [];
        for (const status of [
          "PENDING",
          "PUBLISHED",
          "REJECTED",
          "HIDDEN",
          "DELETED",
        ] as const)
          ids.push(
            (
              await db.feedback.create({
                data: {
                  reviewerId: a,
                  recipientId: b,
                  sportId: sport.id,
                  matchId: games[0],
                  status,
                  submittedById: a,
                  submittedAt: new Date(),
                  analyticsAllowed: true,
                  evidenceAllowed: false,
                  privateAnalyticsAllowed: true,
                  privateAnalyticsConsentAt: new Date(),
                  privateCoachingAllowed: false,
                  privacyNoticeVersion: "feedback-privacy-v1",
                  overallComment: "Original history",
                  ratings: {
                    create: {
                      skillId: skill,
                      rating: 4.3,
                      comment: "Original comment",
                    },
                  },
                },
              })
            ).id,
          );
        const combined = await db.feedback.create({
          data: {
            reviewerId: a,
            recipientId: b,
            sportId: sport.id,
            status: "PUBLISHED",
            submittedById: a,
            submittedAt: new Date(),
          },
        });
        ids.push(combined.id);
        await db.feedbackMatch.createMany({
          data: games.map((matchId) => ({ feedbackId: combined.id, matchId })),
        });
        const second = await db.feedback.create({
          data: {
            reviewerId: a,
            recipientId: b,
            sportId: sport.id,
            matchId: games[1],
            status: "PUBLISHED",
            submittedById: a,
            submittedAt: new Date(),
          },
        });
        ids.push(second.id);
        await db.playerInternalRating.create({
          data: {
            userId: b,
            skillId: skill,
            initialRating: 3,
            currentRating: 4,
          },
        });
        await db.playerInternalRatingEvent.create({
          data: {
            userId: b,
            skillId: skill,
            feedbackId: ids[1],
            type: "FEEDBACK_APPLIED",
            previousRating: 3,
            newRating: 4,
            delta: 1,
            effectiveAt: new Date(),
          },
        });
        const snapshot = async () => ({
          feedback: await db.feedback.findMany({
            where: { id: { in: ids } },
            orderBy: { id: "asc" },
          }),
          ratings: await db.feedbackRating.findMany({
            where: { feedbackId: { in: ids } },
            orderBy: { feedbackId: "asc" },
          }),
          matches: await db.feedbackMatch.findMany({
            where: { feedbackId: { in: ids } },
            orderBy: [{ feedbackId: "asc" }, { matchId: "asc" }],
          }),
          events: await db.playerInternalRatingEvent.findMany({
            where: { userId: b },
            orderBy: { id: "asc" },
          }),
          current: await db.playerInternalRating.findMany({
            where: { userId: b },
          }),
        });
        const before = await snapshot(),
          auditBefore = await auditMatchFeedback(db);
        expect(auditBefore.summary).toMatchObject({
          duplicateGroups: 2,
          affectedRecords: 7,
          excessAssociations: 6,
          recordsWithRatingEvents: 1,
        });
        deploy();
        expect(await snapshot()).toEqual(before);
        expect(
          await db.feedbackMatchClaim.count({
            where: { reviewerKey: `registered:${a}`, recipientId: b },
          }),
        ).toBe(2);
        expect((await auditMatchFeedback(db)).summary).toEqual(
          auditBefore.summary,
        );
        await expect(
          db.feedback.create({
            data: {
              reviewerId: a,
              recipientId: b,
              sportId: sport.id,
              matchId: games[0],
              status: "PUBLISHED",
            },
          }),
        ).rejects.toThrow();
        // Editing a historical duplicate is not rejected by the reservation index.
        await db.feedback.update({
          where: { id: ids[2] },
          data: {
            overallComment: "Authorized historical edit",
            guestSubmissionAuthorization: {
              routinePrivateAccess: true,
              legacyMetadata: "preserved",
            },
          },
        });
        const afterEdit = await snapshot();
        deploy();
        expect(await snapshot()).toEqual(afterEdit);
      } finally {
        await db.$disconnect();
        rmSync(root, { recursive: true, force: true });
      }
    }, 120000);
  },
);
