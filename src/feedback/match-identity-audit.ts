import { Prisma, PrismaClient } from "@prisma/client";
import { options, target } from "../feedback-processing/maintenance";
const associations = Prisma.sql`WITH associations AS (
 SELECT id AS "feedbackId","matchId" FROM "Feedback" WHERE "matchId" IS NOT NULL
 UNION SELECT "feedbackId","matchId" FROM "FeedbackMatch"
), scoped AS (
 SELECT f.id,f."reviewerId",f."recipientId",f.status,f."createdAt",a."matchId",
 CASE WHEN f."reviewerId" IS NOT NULL THEN 'registered:'||f."reviewerId"
 WHEN f."guestInviteNonce" IS NOT NULL AND f."guestSubmissionAuthorization"->>'reviewSessionId'=f."guestInviteNonce"::text THEN 'guest-session:'||f."guestInviteNonce"::text ELSE NULL END AS key
 FROM "Feedback" f JOIN associations a ON a."feedbackId"=f.id
)`;
export async function auditMatchFeedback(
  db: PrismaClient,
  playerId?: string,
  limit = 100,
) {
  const scope = Prisma.sql`(${playerId ?? null}::text IS NULL OR "recipientId"=${playerId ?? null} OR "reviewerId"=${playerId ?? null})`;
  const groups = Prisma.sql`SELECT key,"recipientId","matchId",count(*)::int AS records FROM scoped WHERE key IS NOT NULL AND ${scope} GROUP BY key,"recipientId","matchId" HAVING count(*)>1`;
  const [summary] = await db.$queryRaw<
    any[]
  >(Prisma.sql`${associations}, duplicates AS (${groups}), affected AS (
 SELECT DISTINCT s.id FROM scoped s JOIN duplicates d ON d.key=s.key AND d."recipientId"=s."recipientId" AND d."matchId"=s."matchId"
 ) SELECT (SELECT count(*)::int FROM duplicates) AS "duplicateGroups",
 (SELECT count(*)::int FROM affected) AS "affectedRecords",
 (SELECT coalesce(sum(records-1),0)::int FROM duplicates) AS "excessAssociations",
 (SELECT count(DISTINCT e."feedbackId")::int FROM "PlayerInternalRatingEvent" e JOIN affected a ON a.id=e."feedbackId" WHERE e.type='FEEDBACK_APPLIED') AS "recordsWithRatingEvents",
 (SELECT count(DISTINCT c."feedbackId")::int FROM "InternalRatingContribution" c JOIN affected a ON a.id=c."feedbackId" WHERE c.eligible) AS "recordsWithEligibleContributions",
 (SELECT count(DISTINCT id)::int FROM scoped WHERE key IS NULL AND ${scope}) AS "unverifiableGuestRecords"`);
  const details = await db.$queryRaw<
    any[]
  >(Prisma.sql`${associations}, duplicates AS (${groups})
 SELECT d.key AS "reviewerKey",d."recipientId",d."matchId",d.records,
 jsonb_agg(jsonb_build_object('feedbackId',s.id,'status',s.status,'createdAt',s."createdAt",'hasRatingEvents',EXISTS(SELECT 1 FROM "PlayerInternalRatingEvent" e WHERE e."feedbackId"=s.id AND e.type='FEEDBACK_APPLIED'))) AS feedback
 FROM duplicates d JOIN scoped s ON d.key=s.key AND d."recipientId"=s."recipientId" AND d."matchId"=s."matchId"
 GROUP BY d.key,d."recipientId",d."matchId",d.records ORDER BY d.key,d."recipientId",d."matchId" LIMIT ${limit}`);
  return {
    summary,
    details,
    detailsTruncated: summary.duplicateGroups > details.length,
    note: "Read-only. No review merge/deletion, consent changes, rating replay or AI processing. Shared guest links/nicknames are not stable identities.",
  };
}
async function main() {
  const o = options(["status", ...process.argv.slice(2)]);
  if (o.execute) throw Error("This audit is read-only");
  const selected = target(o, process.env);
  console.log(JSON.stringify({ target: selected, dryRun: true }));
  const db = new PrismaClient();
  try {
    console.log(
      JSON.stringify(
        await auditMatchFeedback(db, o.playerId, o.batchSize),
        null,
        2,
      ),
    );
  } finally {
    await db.$disconnect();
  }
}
if (require.main === module)
  main().catch(() => {
    console.error(
      "Feedback duplicate audit failed. Verify target and schema; no changes were made.",
    );
    process.exitCode = 1;
  });
