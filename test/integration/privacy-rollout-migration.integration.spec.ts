import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
const url = process.env.TEST_PRIVACY_ROLLOUT_DATABASE_URL;
(url ? describe : describe.skip)(
  "unreleased production privacy migration preserves existing records",
  () => {
    it("retains legacy feedback states, flags, ratings, matches, observations, vectors and cached content while preventing use", async () => {
      const target = new URL(url!);
      if (
        !["localhost", "127.0.0.1"].includes(target.hostname) ||
        !target.pathname.startsWith("/privacy_rollout_")
      )
        throw Error(
          "A dedicated disposable local privacy_rollout_ database is required",
        );
      const db = new PrismaClient({ datasources: { db: { url } } });
      try {
        const sport = await db.sport.findUniqueOrThrow({
            where: { slug: "beach-volleyball" },
          }),
          skill = await db.skill.findUniqueOrThrow({
            where: { sportId_slug: { sportId: sport.id, slug: "passing" } },
          });
        const owner = "user_rollout" + randomUUID().replace(/-/g, ""),
          author = "user_author" + randomUUID().replace(/-/g, ""),
          ids = Array.from({ length: 5 }, () => randomUUID());
        const statuses = [
          "PUBLISHED",
          "PENDING",
          "REJECTED",
          "HIDDEN",
          "DELETED",
        ];
        const game = await db.match.create({
          data: {
            createdById: owner,
            sportId: sport.id,
            status: "COMPLETED",
            playedAt: new Date(),
          },
        });
        for (let index = 0; index < ids.length; index++)
          await db.$executeRaw`INSERT INTO "Feedback"(id,"recipientId","reviewerId","sportId","matchId",status,"overallComment","submittedAt","submittedById","analyticsAllowed","evidenceAllowed","privateAnalyticsAllowed","privateAnalyticsConsentAt","privateCoachingAllowed","privateCoachingConsentAt","privacyNoticeVersion","createdAt","updatedAt") VALUES(${ids[index]}::uuid,${owner},${author},${sport.id}::uuid,${game.id}::uuid,${statuses[index]}::"FeedbackStatus",'Stable platform',CURRENT_TIMESTAMP,${author},true,true,true,CURRENT_TIMESTAMP,true,CURRENT_TIMESTAMP,'feedback-privacy-v1',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`;
        // Actual old-schema guest records: no new JSON column exists yet. Preserve
        // every original checkbox/timestamp/status instead of backfilling consent.
        const guestIds = Array.from({ length: 5 }, () => randomUUID());
        for (let index = 0; index < guestIds.length; index++) {
          await db.$executeRaw`INSERT INTO "Feedback"(id,"recipientId","reviewerId","guestName","sportId","matchId",status,"overallComment","submittedAt","analyticsAllowed","evidenceAllowed","privateAnalyticsAllowed","privateAnalyticsConsentAt","privateCoachingAllowed","privateCoachingConsentAt","privacyNoticeVersion","createdAt","updatedAt") VALUES(${guestIds[index]}::uuid,${owner},NULL,${index === 0 ? 'Legacy nickname' : 'Guest reviewer'},${sport.id}::uuid,${game.id}::uuid,${statuses[index]}::"FeedbackStatus",'Historical guest comment',TIMESTAMPTZ '2026-11-07 14:15:00+00',${index % 2 === 0},${index % 2 !== 0},true,TIMESTAMPTZ '2026-11-07 14:15:00+00',${index === 0},${index === 0 ? new Date('2026-11-07T14:15:00Z') : null},'feedback-privacy-v1',TIMESTAMPTZ '2026-11-07 14:15:00+00',TIMESTAMPTZ '2026-11-07 14:15:00+00')`;
          await db.$executeRaw`INSERT INTO "FeedbackRating"("feedbackId","skillId",rating,comment,"createdAt","updatedAt") VALUES(${guestIds[index]}::uuid,${skill.id}::uuid,4.3,'Historical guest skill comment',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`;
        }
        await db.$executeRaw`INSERT INTO "FeedbackRating"("feedbackId","skillId",rating,comment,"createdAt","updatedAt") VALUES(${ids[0]}::uuid,${skill.id}::uuid,4.0,'Stable platform',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`;
        const job = await db.feedbackAnalysisJob.update({
          where: { feedbackId: ids[0] },
          data: {
            status: "COMPLETED",
            sourceHash: "rollout",
            moderation: "ALLOW",
            provider: "test",
            modelVersion: "1",
            promptVersion: "1",
          },
        });
        const observation = await db.feedbackObservation.create({
          data: {
            feedbackId: ids[0],
            generation: job.generation,
            sourceKey: "overall",
            skillId: skill.id,
            themeId: "platform_control",
            sentiment: "positive",
            evidence: "Stable platform",
            fingerprint: "rollout",
            sourceHash: "rollout",
            provider: "test",
            modelVersion: "1",
            promptVersion: "1",
            feedbackCreatedAt: new Date(),
          },
        });
        await db.feedbackEmbeddingJob.create({
          data: {
            observationId: observation.id,
            provider: "test",
            model: "test",
            modelVersion: "1",
            dimensions: 1536,
            templateVersion: "rollout",
            sourceHash: "rollout",
            status: "COMPLETED",
          },
        });
        await db.$executeRaw`INSERT INTO "FeedbackObservationEmbedding"("observationId",provider,model,"modelVersion",dimensions,"templateVersion","sourceHash",vector) VALUES(${observation.id}::uuid,'test','test','1',1536,'rollout','rollout',${JSON.stringify([1, ...Array(1535).fill(0)])}::vector)`;
        await db.playerInternalRating.create({
          data: {
            userId: owner,
            skillId: skill.id,
            initialRating: 3,
            currentRating: 4,
          },
        });
        await db.playerFeedbackAnalysisProfile.upsert({
          where: { userId_sportId: { userId: owner, sportId: sport.id } },
          create: {
            userId: owner,
            sportId: sport.id,
            data: { marker: "retained summary" },
          },
          update: { data: { marker: "retained summary" } },
        });
        const conversation = await db.aiCoachConversation.create({
          data: {
            userId: owner,
            sportId: sport.id,
            title: "Retained",
            expiresAt: new Date(Date.now() + 86400000),
          },
        });
        const turn = await db.aiCoachTurn.create({
          data: {
            userId: owner,
            conversationId: conversation.id,
            question: "Help",
            clientRequestId: randomUUID(),
            requestHash: "test",
            promptVersion: "1",
            status: "COMPLETED",
            response: { marker: "retained answer" },
          },
        });
        const snapshot = () =>
          db.$queryRaw`SELECT to_jsonb(f)-'authorCommentSharingAllowed'-'recipientSharingAuthorizedAt'-'guestSubmissionAuthorization' AS value FROM "Feedback" f WHERE "recipientId"=${owner} ORDER BY id`;
        const before = await snapshot(),
          ratings = await db.feedbackRating.findMany({
            where: { feedbackId: { in: [...ids, ...guestIds] } }, orderBy: {feedbackId:"asc"},
          }),
          gameBefore = await db.match.findUnique({ where: { id: game.id } });
        const result = spawnSync(
          process.execPath,
          ["node_modules/prisma/build/index.js", "migrate", "deploy"],
          {
            cwd: process.cwd(),
            env: { ...process.env, DATABASE_URL: url },
            encoding: "utf8",
            timeout: 60000,
          },
        );
        if (result.status !== 0)
          throw Error("Disposable migration failed: " + result.stderr);
        expect(await snapshot()).toEqual(before);
        expect(
          await db.feedbackRating.findMany({ where: { feedbackId: { in: [...ids, ...guestIds] } }, orderBy:{feedbackId:"asc"} }),
        ).toEqual(ratings);
        expect(await db.match.findUnique({ where: { id: game.id } })).toEqual(
          gameBefore,
        );
        expect(
          Number(
            (
              await db.playerInternalRating.findUniqueOrThrow({
                where: { userId_skillId: { userId: owner, skillId: skill.id } },
              })
            ).currentRating,
          ),
        ).toBe(4);
        expect(
          await db.feedbackObservation.count({ where: { feedbackId: ids[0] } }),
        ).toBe(1);
        const [vectors] = await db.$queryRaw<
          { count: number }[]
        >`SELECT count(*)::int AS count FROM "FeedbackObservationEmbedding" WHERE "observationId"=${observation.id}::uuid`;
        expect(vectors.count).toBe(1);
        expect(
          (
            await db.playerFeedbackAnalysisProfile.findUniqueOrThrow({
              where: { userId_sportId: { userId: owner, sportId: sport.id } },
            })
          ).data,
        ).toEqual({ marker: "retained summary" });
        const stored = await db.aiCoachTurn.findUniqueOrThrow({
          where: { id: turn.id },
        });
        expect(stored.response).toEqual({ marker: "retained answer" });
        expect(stored.errorCode).toBe("OUTDATED");
        const [visibility] = await db.$queryRaw<
          { sources: number; observations: number; privateSources: number }[]
        >`SELECT (SELECT count(*)::int FROM "AnalysisEligibleFeedback" WHERE "recipientId"=${owner}) AS sources,(SELECT count(*)::int FROM "EligibleFeedbackObservation" WHERE "feedbackId"=${ids[0]}::uuid) AS observations,(SELECT count(*)::int FROM "PrivateAnalyticsEligibleFeedback" WHERE "recipientId"=${owner}) AS "privateSources"`;
        expect(visibility.sources).toBe(0);
        expect(visibility.observations).toBe(0);
        expect(visibility.privateSources).toBe(2);
        expect(await db.feedback.count({where:{id:{in:guestIds},reviewerId:null,guestSubmissionAuthorization:{equals:(await import('@prisma/client')).Prisma.DbNull}}})).toBe(5);
        // Prisma tracks the applied migration. Repeating deploy is idempotent,
        // including original source timestamps and historical checkbox values.
        const afterFirstDeploy = await snapshot();
        const repeat = spawnSync(process.execPath,["node_modules/prisma/build/index.js","migrate","deploy"],{
          cwd:process.cwd(),env:{...process.env,DATABASE_URL:url},encoding:"utf8",timeout:60000,
        });
        if(repeat.status!==0) throw Error("Repeated disposable migration failed: "+repeat.stderr);
        expect(await snapshot()).toEqual(afterFirstDeploy);
      } finally {
        await db.$disconnect();
      }
    }, 120000);
  },
);
