import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { ClerkUserService } from "../auth/clerk/users";
import { clerkRetry } from "../auth/clerk/retry";
import {
  feedbackPreferences,
  feedbackPrivacyNotice,
  FEEDBACK_PRIVACY_NOTICE_VERSION,
  preferenceSchema,
  DEFAULT_FEEDBACK_PRIVACY,
  PRIVACY_KEYS,
  PrivacyKey,
} from "./preferences";
import { FeedbackPrivacyPolicyService } from "./policy";
import { randomUUID } from "node:crypto";
@Injectable()
export class FeedbackPrivacyPreferencesService {
  constructor(
    private db: PrismaService,
    private users: ClerkUserService,
  ) {}
  async get(id: string) {
    return feedbackPreferences(await this.users.getUserById(id, true));
  }
  async coachingStatus(id: string) {
    return new FeedbackPrivacyPolicyService(this.db, this.users).coachingStatus(
      id,
    );
  }
  async update(
    id: string,
    input: Partial<Record<PrivacyKey, boolean>> & {
      requestId?: string;
      reviewNoticeVersion?: number;
    },
  ) {
    if (
      input.reviewNoticeVersion !== undefined &&
      input.reviewNoticeVersion !== FEEDBACK_PRIVACY_NOTICE_VERSION
    )
      throw new BadRequestException(
        "Privacy notice version changed. Refresh and review it again.",
      );
    const supplied = Object.keys(input).filter(
      (k) => k !== "requestId" && k !== "reviewNoticeVersion",
    );
    if (supplied.some((k) => !PRIVACY_KEYS.includes(k as PrivacyKey)))
      throw new BadRequestException("Unknown privacy preference");
    const keys = supplied.filter((k) => input[k as PrivacyKey] !== undefined);
    if (
      !keys.length ||
      keys.some(
        (k) =>
          !PRIVACY_KEYS.includes(k as PrivacyKey) ||
          typeof input[k as PrivacyKey] !== "boolean",
      )
    )
      throw new BadRequestException(
        "Supply one or more boolean privacy preferences",
      );
    return this.users.withPlayerLock(id, async () => {
      const current = await this.users.getUserById(id, true);
      const before = feedbackPreferences(current),
        initialize = !preferenceSchema.safeParse(
          current.privateMetadata.feedbackPrivacy,
        ).success;
      const requestId = input.requestId ?? randomUUID();
      const existing = await this.db.privacyPreferenceEvent.findMany({
        where: { clerkUserId: id, requestId },
      });
      if (
        existing.length &&
        (existing.length !== keys.length ||
          existing.some(
            (e) => input[e.preferenceKey as PrivacyKey] !== e.newValue,
          ))
      )
        throw new BadRequestException(
          "Request ID already used for a different privacy change",
        );
      if (existing.length && existing.every((e) => e.status === "APPLIED")) {
        if (input.reviewNoticeVersion !== undefined)
          await this.addressNoticeLocked(id, "reviewed");
        return this.get(id);
      }
      const latest = existing.length
        ? []
        : await this.db.privacyPreferenceEvent.findMany({
            where: { clerkUserId: id, preferenceKey: { in: keys } },
            distinct: ["preferenceKey"],
            orderBy: [{ changedAt: "desc" }, { id: "desc" }],
          });
      const activeKeys = keys.filter((k) => {
        if (existing.length)
          return (
            existing.find((e) => e.preferenceKey === k)?.status !== "APPLIED"
          );
        const previous = latest.find((e) => e.preferenceKey === k);
        return (
          initialize ||
          before[k as PrivacyKey] !== input[k as PrivacyKey] ||
          !previous ||
          previous.status !== "APPLIED" ||
          previous.newValue !== input[k as PrivacyKey]
        );
      });
      const artifactKeys = activeKeys.filter(
        (k) =>
          k.startsWith("allowAi") &&
          (input[k as PrivacyKey] === true ||
            before[k as PrivacyKey] === true ||
            latest.find((e) => e.preferenceKey === k)?.newValue === true ||
            existing.length > 0),
      );
      if (!existing.length)
        await this.db.privacyPreferenceEvent.createMany({
          data: keys.map((k) => ({
            clerkUserId: id,
            preferenceKey: k,
            previousValue: before[k as PrivacyKey],
            newValue: input[k as PrivacyKey]!,
            requestId,
            status: activeKeys.includes(k) ? "PENDING" : "APPLIED",
          })),
        });
      const patch = Object.fromEntries(
        activeKeys.map((k) => [k, input[k as PrivacyKey]]),
      );
      let saved: ReturnType<typeof feedbackPreferences>;
      try {
        // Dedicated Clerk endpoint recursively merges only this private namespace. Roles/profile untouched.
        const user = activeKeys.length
          ? await clerkRetry(() =>
              this.users.client().users.updateUserMetadata(id, {
                privateMetadata: {
                  feedbackPrivacy: {
                    version: 1,
                    policyVersion: "1",
                    ...(initialize ? DEFAULT_FEEDBACK_PRIVACY : {}),
                    ...patch,
                    updatedAt: new Date().toISOString(),
                    requestId,
                  },
                },
              }),
            )
          : current;
        this.users.invalidate(id);
        saved = feedbackPreferences(user);
        if (keys.some((k) => saved[k as PrivacyKey] !== input[k as PrivacyKey]))
          throw Error("Preference verification failed");
      } catch {
        await this.db.privacyPreferenceEvent.updateMany({
          where: { clerkUserId: id, requestId, status: { not: "APPLIED" } },
          data: { status: "FAILED" },
        });
        throw new ServiceUnavailableException(
          "Could not save privacy settings. Optional processing remains blocked; retry your change.",
        );
      }
      try {
        // Changed/unreconciled purposes block SQL until quarantine completes. Unchanged choices stay usable.
        if (artifactKeys.length)
          await new FeedbackPrivacyPolicyService(
            this.db,
            this.users,
          ).quarantineUser(
            id,
            artifactKeys.includes("allowAiAnalysisOfReceivedFeedback")
              ? artifactKeys.includes("allowAiAnalysisOfWrittenFeedback")
                ? "both"
                : "received"
              : "written",
          );
        await this.db.privacyPreferenceEvent.updateMany({
          where: { clerkUserId: id, requestId },
          data: { status: "APPLIED" },
        });
      } catch {
        throw new ServiceUnavailableException(
          "Clerk saved your preference, but privacy cleanup is pending. Retry to finish; optional processing remains blocked.",
        );
      }
      if (input.reviewNoticeVersion !== undefined)
        await this.addressNoticeLocked(id, "reviewed");
      return saved;
    });
  }
  async notice(id: string) {
    return feedbackPrivacyNotice(await this.users.getUserById(id, true));
  }
  async dismissNotice(id: string, version: number) {
    if (version !== FEEDBACK_PRIVACY_NOTICE_VERSION)
      throw new BadRequestException(
        "Privacy notice version changed. Refresh and review it again.",
      );
    return this.users.withPlayerLock(id, async () => {
      await this.addressNoticeLocked(id, "dismissed");
      return this.notice(id);
    });
  }
  private async addressNoticeLocked(
    id: string,
    action: "reviewed" | "dismissed",
  ) {
    const current = await this.users.getUserById(id, true),
      notice = feedbackPrivacyNotice(current);
    const recorded = current.privateMetadata.feedbackPrivacyNotice as
      { version?: number } | undefined;
    if (
      typeof recorded?.version === "number" &&
      recorded.version > FEEDBACK_PRIVACY_NOTICE_VERSION
    )
      return;
    if (
      (action === "dismissed" && !notice.shouldShow) ||
      (action === "reviewed" && notice.reviewedAt)
    )
      return;
    try {
      const expected = new Date().toISOString();
      const updated = await clerkRetry(() =>
        this.users.client().users.updateUserMetadata(id, {
          privateMetadata: {
            feedbackPrivacyNotice: {
              version: FEEDBACK_PRIVACY_NOTICE_VERSION,
              reviewedAt: action === "reviewed" ? expected : notice.reviewedAt,
              dismissedAt:
                action === "dismissed" ? expected : notice.dismissedAt,
            },
          },
        }),
      );
      this.users.invalidate(id);
      const saved = feedbackPrivacyNotice(updated);
      if (
        saved.shouldShow ||
        (action === "reviewed" ? saved.reviewedAt : saved.dismissedAt) !==
          expected
      )
        throw Error("Notice not saved");
    } catch {
      throw new ServiceUnavailableException(
        "The notice acknowledgment could not be saved. Any saved privacy choices remain in effect; retry to finish acknowledging the notice.",
      );
    }
  }
}
