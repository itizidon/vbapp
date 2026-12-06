import { z } from "zod";
export const GUEST_NOTICE_VERSION = "guest-feedback-v2";
export const GUEST_TERMS_VERSION = "feedback-submission-v1";
export const GUEST_NOTICE_TEXT = "BVBTips stores your feedback and uses eligible ratings for the player's private feedback history and performance analytics. Your chosen display name and comments may be shown to people with match access only after the receiving player approves sharing and their privacy settings permit it. Optional coaching with OpenAI requires the separate Submit with AI coaching action. Please avoid sensitive personal information. See our Terms and Privacy Policy.";
export const guestAuthorizationSchema = z.object({ version: z.literal(1), reviewSessionId:z.uuid().optional(), method: z.enum(["DIRECT_GUEST_FORM", "DELEGATED_GUEST", "UNVERIFIED_LEGACY_FORM"]), noticeId: z.uuid().nullable(), noticeVersion: z.string().nullable(), termsVersion: z.string().nullable(), noticeServedAt: z.iso.datetime().nullable(), acknowledgedAt: z.iso.datetime().nullable(), aiAuthorizedAt: z.iso.datetime().nullable(), adultAttested: z.boolean(), purposes: z.array(z.enum(["STORAGE", "PRIVATE_ANALYTICS", "MATCH_COMMENTS", "EXTERNAL_AI_COACHING"])) });
export type GuestAuthorization = z.infer<typeof guestAuthorizationSchema>;
export function guestPurpose(value: unknown, purpose: GuestAuthorization["purposes"][number]) {
    const parsed = guestAuthorizationSchema.safeParse(value);
    if (!parsed.success)
        return false;
    const a = parsed.data;
    return a.method === "DIRECT_GUEST_FORM" && a.noticeVersion === GUEST_NOTICE_VERSION && a.termsVersion === GUEST_TERMS_VERSION && !!a.noticeId && !!a.noticeServedAt && !!a.acknowledgedAt && a.noticeServedAt <= a.acknowledgedAt && a.purposes.includes(purpose) && (purpose !== "EXTERNAL_AI_COACHING" || !!a.aiAuthorizedAt && a.adultAttested);
}
