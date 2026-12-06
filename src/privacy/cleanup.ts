import { Prisma, PrismaClient } from "@prisma/client";
import { ClerkUserService } from "../auth/clerk/users";
import { feedbackPreferences } from "./preferences";
import type { Options } from "../feedback-processing/maintenance";
/** Only optional derived data is removed, after an explicit operator-approved retention action. */
export async function cleanupPrivacyArtifacts(
  db: PrismaClient,
  o: Options,
  users = new ClerkUserService(),
) {
  const rows = await db.feedbackAnalysisJob.findMany({
    where: {
      status: "SKIPPED",
      errorCode: "PRIVACY_CLEANUP_PENDING",
      ...(o.playerId
        ? {
            feedback: {
              OR: [{ recipientId: o.playerId }, { reviewerId: o.playerId }],
            },
          }
        : {}),
    },
    take: o.batchSize,
    orderBy: [{ updatedAt: "asc" }, { feedbackId: "asc" }],
    include: { feedback: true },
  });
  const counts = { candidates: rows.length, cleaned: 0, skipped: 0, failed: 0 };
  for (const row of rows) {
    if (!o.execute) continue;
    try {
      const f = row.feedback;
      // Outages never become guessed revocations. A known OFF value or existing source restriction is required.
      const read = async (
        id: string,
        key:
          | "allowAiAnalysisOfReceivedFeedback"
          | "allowAiAnalysisOfWrittenFeedback",
      ) => {
        try {
          return feedbackPreferences(await users.getUserById(id, true))[key];
        } catch {
          return null;
        }
      };
      const [recipient, author] = await Promise.all([
        read(f.recipientId, "allowAiAnalysisOfReceivedFeedback"),
        f.reviewerId
          ? read(f.reviewerId, "allowAiAnalysisOfWrittenFeedback")
          : Promise.resolve(true),
      ]);
      const sourceDenied =
        !f.privateAnalyticsAllowed ||
        !f.privateCoachingAllowed ||
        ["HIDDEN", "DELETED", "REJECTED"].includes(f.status);
      if (!sourceDenied && recipient !== false && author !== false) {
        counts.skipped++;
        continue;
      }
      const done = await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Feedback" WHERE id=${f.id}::uuid FOR UPDATE`;
        const job = await tx.feedbackAnalysisJob.findFirst({
          where: {
            feedbackId: f.id,
            status: "SKIPPED",
            errorCode: "PRIVACY_CLEANUP_PENDING",
            generation: row.generation,
          },
        });
        const [eligibility] = await tx.$queryRaw<
          { eligible: boolean }[]
        >`SELECT feedback_analysis_eligible(f) AS eligible FROM "Feedback" f WHERE f.id=${f.id}::uuid`;
        if (!job || eligibility?.eligible) return false;
        await tx.feedbackObservation.deleteMany({
          where: { feedbackId: f.id },
        });
        await tx.feedbackAnalysisJob.update({
          where: { feedbackId: f.id },
          data: { errorCode: "PRIVACY_CLEANUP_COMPLETE" },
        });
        await tx.playerFeedbackAnalysisProfile.updateMany({
          where: { userId: f.recipientId, sportId: f.sportId },
          data: { data: {}, stale: true, revision: { increment: 1 } },
        });
        await tx.aiCoachTurn.updateMany({
          where: { userId: f.recipientId },
          data: {
            response: Prisma.DbNull,
            sourceRevision: null,
            errorCode: "OUTDATED",
            status: "FAILED",
          },
        });
        return true;
      });
      if (done) counts.cleaned++;
      else counts.skipped++;
    } catch {
      counts.failed++;
    }
  }
  return counts;
}
