import { z } from "zod";
export const PRIVACY_KEYS = [
  "showApprovedFeedback",
  "showPublicSkillRatings",
  "allowAiAnalysisOfReceivedFeedback",
  "allowAiAnalysisOfWrittenFeedback",
] as const;
export type PrivacyKey = (typeof PRIVACY_KEYS)[number];
export const DEFAULT_FEEDBACK_PRIVACY = Object.freeze({
  showApprovedFeedback: false,
  showPublicSkillRatings: false,
  allowAiAnalysisOfReceivedFeedback: false,
  allowAiAnalysisOfWrittenFeedback: false,
});
export type FeedbackPrivacyPreferences = typeof DEFAULT_FEEDBACK_PRIVACY;
export const preferenceSchema = z.object({
  version: z.literal(1),
  policyVersion: z.literal("1").default("1"),
  showApprovedFeedback: z.boolean().default(false),
  showPublicSkillRatings: z.boolean().default(false),
  allowAiAnalysisOfReceivedFeedback: z.boolean().default(false),
  allowAiAnalysisOfWrittenFeedback: z.boolean().default(false),
  updatedAt: z.iso.datetime().nullable().default(null),
  requestId: z.uuid().optional(),
});
export function feedbackPreferences(user: {
  privateMetadata: Record<string, unknown>;
}) {
  const value = preferenceSchema.safeParse(
    user.privateMetadata.feedbackPrivacy,
  );
  return value.success
    ? value.data
    : {
        ...DEFAULT_FEEDBACK_PRIVACY,
        version: 1 as const,
        policyVersion: "1" as const,
        updatedAt: null,
      };
}

export const FEEDBACK_PRIVACY_NOTICE_VERSION = 1;
const noticeSchema = z.object({
  version: z.number().int().min(1),
  reviewedAt: z.iso.datetime().nullable().default(null),
  dismissedAt: z.iso.datetime().nullable().default(null),
});
export function feedbackPrivacyNotice(
  user: { privateMetadata: Record<string, unknown> },
  version = FEEDBACK_PRIVACY_NOTICE_VERSION,
) {
  const parsed = noticeSchema.safeParse(
    user.privateMetadata.feedbackPrivacyNotice,
  );
  const notice = parsed.success
    ? parsed.data
    : {
        version: FEEDBACK_PRIVACY_NOTICE_VERSION,
        reviewedAt: null,
        dismissedAt: null,
      };
  const addressed =
    notice.version > version ||
    (notice.version === version && !!(notice.reviewedAt || notice.dismissedAt));
  return {
    version,
    reviewedAt: addressed ? notice.reviewedAt : null,
    dismissedAt: addressed ? notice.dismissedAt : null,
    shouldShow: !addressed,
    preferences: feedbackPreferences(user),
  };
}
