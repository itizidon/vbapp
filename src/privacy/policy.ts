import {guestPurpose} from "../feedback/guest-authorization";
import { Injectable, ForbiddenException } from "@nestjs/common";
import { PrismaClient, Feedback } from "@prisma/client";
import { ClerkUserService } from "../auth/clerk/users";
import { feedbackPreferences, PrivacyKey } from "./preferences";
import { publicPlayer, privatePlayer } from "../auth/clerk/metadata";
import { calculateAge } from "../common/player-profile";
import { randomUUID } from "node:crypto";

/** Live Clerk reads: no session claims or TTL cache may authorize disclosure/provider use. */
@Injectable()
export class FeedbackPrivacyPolicyService {
  constructor(
    readonly db: PrismaClient,
    readonly users = new ClerkUserService(),
  ) {}
  async allows(id: string, key: PrivacyKey): Promise<boolean> {
    try {
      const user = await this.users.getUserById(id, true);
      if (!feedbackPreferences(user)[key]) return false;
      if (key.startsWith("allowAi")) {
        // Preserve existing account eligibility; unknown/underage accounts cannot opt into external processing.
        const age = calculateAge(privatePlayer(user).birthDate);
        if (age === null || age < 18) return false;
      }
      return true;
    } catch {
      return false;
    }
  }
  /** Read-only explanation; never imports Clerk opt-ins into the SQL permission gate. */
  async coachingStatus(
    id: string,
  ): Promise<{
    code: string;
    message: string;
    canReapplySavedChoices: boolean;
  }> {
    const result = (
      code: string,
      message: string,
      canReapplySavedChoices = false,
    ) => ({ code, message, canReapplySavedChoices });
    try {
      const user = await this.users.getUserById(id, true);
      if (!feedbackPreferences(user).allowAiAnalysisOfReceivedFeedback)
        return result(
          "DISABLED",
          "Private AI coaching is disabled in your account privacy settings",
        );
      const age = calculateAge(privatePlayer(user).birthDate);
      if (age === null)
        return result(
          "AGE_REQUIRED",
          "Your AI privacy choice is saved, but coaching requires your date of birth. Update your player details in Account Settings.",
        );
      if (age < 18)
        return result(
          "UNDERAGE",
          "Your AI privacy choice is saved, but external AI coaching is available only to adults aged 18 or older.",
        );
      const event = await this.db.privacyPreferenceEvent.findFirst({
        where: {
          clerkUserId: id,
          preferenceKey: "allowAiAnalysisOfReceivedFeedback",
        },
        orderBy: [{ changedAt: "desc" }, { id: "desc" }],
      });
      if (!event || (event.status === "APPLIED" && !event.newValue))
        return result(
          "SYNC_REQUIRED",
          "Your AI choice is saved, but its processing permission has not been applied. Open Account Settings → Feedback & Privacy and select Apply saved choices.",
          true,
        );
      if (event.status !== "APPLIED")
        return result(
          "SAVE_INCOMPLETE",
          "Your AI choice is saved, but its privacy update did not finish. Open Account Settings → Feedback & Privacy and select Apply saved choices to retry.",
          true,
        );
      const [reviewers] = await this.db.$queryRaw<{ blocked: boolean }[]>`
        WITH latest AS (
          SELECT DISTINCT ON ("clerkUserId") "clerkUserId",status
          FROM "PrivacyPreferenceEvent" WHERE "preferenceKey"='allowAiAnalysisOfWrittenFeedback'
          AND "clerkUserId" IN (SELECT "reviewerId" FROM "Feedback" WHERE "recipientId"=${id} AND "reviewerId" IS NOT NULL)
          ORDER BY "clerkUserId","changedAt" DESC,id DESC
        ) SELECT EXISTS(SELECT 1 FROM latest WHERE status<>'APPLIED') AS blocked`;
      if (reviewers?.blocked)
        return result(
          "REVIEWER_UPDATE_PENDING",
          "A contributing feedback privacy update is incomplete. Coaching stays blocked until that update finishes; changing your own choices cannot authorize another reviewer's feedback.",
        );
      return result(
        "READY",
        "Your account privacy checks are complete. Coaching also requires eligible feedback, a prepared analytical profile and an available coaching service.",
      );
    } catch {
      return result(
        "UNAVAILABLE",
        "Your coaching privacy status could not be verified. Please retry; optional AI processing remains blocked when permission cannot be verified.",
      );
    }
  }
  async assertPlayerCurrent(id: string): Promise<void> {
    if (await this.ensurePlayerCurrent(id)) return;
    const status = await this.coachingStatus(id);
    throw new ForbiddenException(status.code === "READY"
      ? "Your feedback privacy state changed. Please try again for a current analysis."
      : status.message);
  }
  async canAnalyzeFeedback(
    f: Pick<Feedback, "id" | "recipientId" | "reviewerId">,
  ) {
    const [recipient, author] = await Promise.all([
      this.allows(f.recipientId, "allowAiAnalysisOfReceivedFeedback"),
      f.reviewerId
        ? this.allows(f.reviewerId, "allowAiAnalysisOfWrittenFeedback")
        : Promise.resolve(true),
    ]);
    if (!recipient || !author)
      return {
        eligible: false,
        reason: !recipient ? "RECIPIENT_PRIVACY" : "AUTHOR_PRIVACY",
      };
    // Includes publication, approval/pending disclosure, moderation, guest per-submission consent and audit gate.
    const rows = await this.db.$queryRaw<
      { eligible: boolean }[]
    >`SELECT feedback_analysis_eligible(f) AS eligible FROM "Feedback" f WHERE id=${f.id}::uuid`;
    return {
      eligible: rows[0]?.eligible === true,
      reason: rows[0]?.eligible ? "ALLOWED" : "SOURCE_INELIGIBLE",
    };
  }
  async canDisplayFeedbackToViewer(
    f: Feedback & { analysisJob?: { moderation: string } | null },
    actor: string,
    matchId: string,
  ) {
    if(f.status!=="PUBLISHED" || f.rejectedAt || !f.recipientSharingAuthorizedAt || !["ALLOW","UNASSESSED"].includes(f.analysisJob?.moderation??"UNASSESSED")) return false;
    if(f.reviewerId) {
      if(!f.approvedAt || f.approvedById!==f.reviewerId || !f.authorCommentSharingAllowed) return false;
    } else {
      if(!guestPurpose(f.guestSubmissionAuthorization,"MATCH_COMMENTS")) return false;
      const approval=await this.db.feedbackPrivacyEvent.findFirst({where:{feedbackId:f.id,purpose:"GUEST_COMMENT_DISPLAY_APPROVAL",allowed:true,actorId:f.recipientId,actorRole:"RECIPIENT"}});
      if(!approval) return false;
    }
    if (!(await this.allows(f.recipientId, "showApprovedFeedback")))
      return false;
    const associated =
      f.matchId === matchId ||
      !!(await this.db.feedbackMatch.findUnique({
        where: { feedbackId_matchId: { feedbackId: f.id, matchId } },
      }));
    if (!associated) return false;
    return !!(await this.db.match.findFirst({
      where: {
        id: matchId,
        OR: [
          { createdById: actor },
          { participants: { some: { userId: actor, status: "ACCEPTED" } } },
        ],
      },
    }));
  }
  async canShowRatings(actor: string, target: string) {
    if (actor === target) return true;
    try {
      const user = await this.users.getUserById(target, true);
      return (
        publicPlayer(user).isPublic &&
        feedbackPreferences(user).showPublicSkillRatings
      );
    } catch {
      return false;
    }
  }
  /** Quarantine affected artifacts and mixed outputs; physical retention cleanup is separate and explicit. */
  async quarantineUser(
    id: string,
    role: "received" | "written" | "both" = "both",
  ) {
    await this.db.$transaction(
      async (tx) => {
        const sources = await tx.$queryRaw<
          { id: string; recipientId: string }[]
        >`SELECT id,"recipientId" FROM "Feedback" WHERE (${role} IN ('received','both') AND "recipientId"=${id}) OR (${role} IN ('written','both') AND "reviewerId"=${id}) ORDER BY id FOR UPDATE`;
        const recipients = [
          ...new Set([
            ...(role === "written" ? [] : [id]),
            ...sources.map((f) => f.recipientId),
          ]),
        ];
        const ids = sources.map((f) => f.id);
        await tx.feedbackAnalysisJob.updateMany({
          where: { feedbackId: { in: ids } },
          data: {
            status: "SKIPPED",
            generation: { increment: 1 },
            leaseToken: null,
            leaseUntil: null,
            errorCode: "PRIVACY_CLEANUP_PENDING",
          },
        });
        await tx.playerFeedbackAnalysisProfile.updateMany({
          where: { userId: { in: recipients } },
          data: {
            stale: true,
            revision: { increment: 1 },
            invalidatedAt: new Date(),
          },
        });
        await tx.aiCoachTurn.updateMany({
          where: { userId: { in: recipients } },
          data: {
            errorCode: "OUTDATED",
            status: "FAILED",
          },
        });
      },
      { timeout: 20000 },
    );
  }
  /** Validate all contributing authors before using even an aggregate/cached profile.
   * Direct Clerk opt-outs are reconciled to a deny-only audit event. No external opt-in is inferred. */
  async ensurePlayerCurrent(id: string): Promise<boolean> {
    try {
      return await this.currentPlayerPrivacy(id);
    } catch {
      return false;
    }
  }
  private async currentPlayerPrivacy(id: string): Promise<boolean> {
    // A failed/pending cross-store update must block MIXED caches too, even though SQL
    // already excludes that author's rows. Otherwise a pre-cleanup aggregate could leak.
    const [gate] = await this.db.$queryRaw<
      { allowed: boolean; blocked: boolean }[]
    >`
      WITH latest AS (
        SELECT DISTINCT ON ("clerkUserId","preferenceKey") "clerkUserId","preferenceKey",status
        FROM "PrivacyPreferenceEvent" WHERE
        ("clerkUserId"=${id} AND "preferenceKey"='allowAiAnalysisOfReceivedFeedback') OR
        ("preferenceKey"='allowAiAnalysisOfWrittenFeedback' AND "clerkUserId" IN
          (SELECT "reviewerId" FROM "Feedback" WHERE "recipientId"=${id} AND "reviewerId" IS NOT NULL))
        ORDER BY "clerkUserId","preferenceKey","changedAt" DESC,id DESC
      ) SELECT account_feedback_permission(${id},'allowAiAnalysisOfReceivedFeedback') AS allowed,
       EXISTS(SELECT 1 FROM latest WHERE status<>'APPLIED') AS blocked`;
    if (!gate?.allowed || gate.blocked) return false;

    if (!(await this.allows(id, "allowAiAnalysisOfReceivedFeedback"))) {
      const [projection] = await this.db.$queryRaw<
        { allowed: boolean }[]
      >`SELECT account_feedback_permission(${id},'allowAiAnalysisOfReceivedFeedback') AS allowed`;
      if (projection?.allowed) {
        await this.db.privacyPreferenceEvent.create({
          data: {
            clerkUserId: id,
            preferenceKey: "allowAiAnalysisOfReceivedFeedback",
            previousValue: true,
            newValue: false,
            status: "APPLIED",
            source: "LIVE_DENY_RECONCILIATION",
            requestId: randomUUID(),
          },
        });
        await this.quarantineUser(id, "received");
      }
      return false;
    }
    const rows = await this.db.$queryRaw<
      { reviewerId: string | null }[]
    >`SELECT DISTINCT "reviewerId" FROM "AnalysisEligibleFeedback" WHERE "recipientId"=${id}`;
    for (const row of rows)
      if (
        row.reviewerId &&
        !(await this.allows(row.reviewerId, "allowAiAnalysisOfWrittenFeedback"))
      ) {
        const author = row.reviewerId;
        await this.db.privacyPreferenceEvent.create({
          data: {
            clerkUserId: author,
            preferenceKey: "allowAiAnalysisOfWrittenFeedback",
            previousValue: true,
            newValue: false,
            status: "APPLIED",
            source: "LIVE_DENY_RECONCILIATION",
            requestId: randomUUID(),
          },
        });
        await this.quarantineUser(author, "written");
        return false;
      }
    return true;
  }
}
