import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { ClerkUserService } from "../auth/clerk/users";
import { feedbackPreferences, feedbackPrivacyNotice } from "./preferences";
import { cleanupPrivacyArtifacts } from "./cleanup";
import { PrismaClient } from "@prisma/client";
import { options, target } from "../feedback-processing/maintenance";
async function main() {
  const args = process.argv.slice(2),
    cleanup = args[0] === "cleanup";
  const approved = args.includes("--confirm-artifact-cleanup");
  const o = options([
    "status",
    ...(cleanup ? args.slice(1) : args).filter(
      (a) => a !== "--confirm-artifact-cleanup",
    ),
  ]);
  if (o.execute && cleanup && !approved)
    throw Error(
      "Explicit retention approval --confirm-artifact-cleanup is required",
    );
  if (o.execute && !cleanup)
    throw Error(
      "Privacy status is read-only; change choices through the authenticated account settings.",
    );
  const selected = target(o, process.env);
  console.log(
    JSON.stringify({
      target: selected,
      dryRun: !o.execute,
      note: "No Clerk writes, permission grants, AI processing, or original-feedback changes.",
    }),
  );
  const db = new PrismaClient();
  try {
    if (cleanup) {
      console.log(JSON.stringify(await cleanupPrivacyArtifacts(db, o)));
      return;
    }
    const [tables] = await db.$queryRaw<
      { installed: boolean }[]
    >`SELECT to_regclass('public."PrivacyPreferenceEvent"') IS NOT NULL AS installed`;
    const [sources] = await db.$queryRaw<
      {
        feedback: number;
        legacyPrivateGrants: number;
        legacyAnalytics: number;
        legacyEvidence: number;
        legacyPublicAggregates: number;
      }[]
    >`SELECT count(*)::int AS feedback,count(*) FILTER(WHERE "privateAnalyticsAllowed" AND "privateCoachingAllowed")::int AS "legacyPrivateGrants",count(*) FILTER(WHERE "analyticsAllowed")::int AS "legacyAnalytics",count(*) FILTER(WHERE "evidenceAllowed")::int AS "legacyEvidence",count(*) FILTER(WHERE "publicAnalyticsAllowed")::int AS "legacyPublicAggregates" FROM "Feedback" WHERE (${o.playerId ?? null}::text IS NULL OR "recipientId"=${o.playerId ?? null} OR "reviewerId"=${o.playerId ?? null})`;
    const statuses = await db.feedback.groupBy({
      by: ["status"],
      _count: true,
    });
    const jobs = await db.feedbackAnalysisJob.groupBy({
      by: ["status", "errorCode"],
      _count: true,
    });
    const [artifacts] = await db.$queryRaw<
      {
        observations: number;
        embeddings: number;
        profiles: number;
        storedCoachAnswers: number;
      }[]
    >`SELECT (SELECT count(*)::int FROM "FeedbackObservation") AS observations,(SELECT count(*)::int FROM "FeedbackObservationEmbedding") AS embeddings,(SELECT count(*)::int FROM "PlayerFeedbackAnalysisProfile") AS profiles,(SELECT count(*)::int FROM "AiCoachTurn" WHERE response IS NOT NULL AND response<>'null'::jsonb) AS "storedCoachAnswers"`;
    const migrationName = "20261205010000_account_feedback_privacy";
    const checksum = createHash("sha256")
      .update(readFileSync(`prisma/migrations/${migrationName}/migration.sql`))
      .digest("hex");
    const [applied] = await db.$queryRaw<
      {
        checksum: string;
        finished_at: Date | null;
        rolled_back_at: Date | null;
      }[]
    >`SELECT checksum,finished_at,rolled_back_at FROM "_prisma_migrations" WHERE migration_name=${migrationName} ORDER BY started_at DESC LIMIT 1`;
    const migration = {
      name: migrationName,
      applied: !!applied?.finished_at,
      checksumMatches: applied?.checksum === checksum,
      reviewRequired: !!applied && applied.checksum !== checksum,
      note:
        applied && applied.checksum !== checksum
          ? "An earlier unreleased variant was recorded. Do not reset, replay, or rewrite its migration history. Review the rollout guide before production."
          : "Pending migrations use the retained-artifact rollout.",
    };
    const selectedAccountPrivacy = o.playerId
      ? await (() =>
          new ClerkUserService()
            .getUserById(o.playerId!, true)
            .then((user) => ({
              preferences: feedbackPreferences(user),
              notice: feedbackPrivacyNotice(user),
            })))()
      : null;
    const audit = tables.installed
      ? await db.privacyPreferenceEvent.groupBy({
          by: ["status", "preferenceKey"],
          where: o.playerId ? { clerkUserId: o.playerId } : {},
          _count: true,
        })
      : [];
    console.log(
      JSON.stringify(
        {
          migrationInstalled: tables.installed,
          optionalDefaults: "all false; no legacy grants mapped",
          sources,
          globalInventory: { statuses, jobs, artifacts },
          migration,
          selectedAccountPrivacy: await selectedAccountPrivacy,
          audit,
          recovery:
            "Retry pending/failed changes in Account → Feedback & Privacy. The SQL gate remains closed until Clerk write and cleanup complete.",
        },
        null,
        2,
      ),
    );
  } finally {
    await db.$disconnect();
  }
}
main().catch(() => {
  console.error(
    "Privacy status failed. Check the selected environment and migration state; no permissions were changed.",
  );
  process.exitCode = 1;
});
