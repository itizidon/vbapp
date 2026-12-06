import { PrismaClient, Prisma } from "@prisma/client";
import { PRIVACY_NOTICE_VERSION } from "./privacy";
// The basic private charts use numerical-only permission; AI profiles/tools use the stricter SQL AI view.
export function privateAnalyticsWhere(
  db: PrismaClient,
  recipientId: string,
): Prisma.FeedbackWhereInput {
  return {
    recipientId,
    status: "PUBLISHED",
    OR:[{privateAnalyticsAllowed:true,privateAnalyticsConsentAt:{not:null},privacyNoticeVersion:PRIVACY_NOTICE_VERSION,
      OR:[{reviewerId:{not:null}},{guestSubmissionAuthorization:{equals:Prisma.DbNull}}]},
      {reviewerId:null,AND:[
        {guestSubmissionAuthorization:{path:["version"],equals:1}},
        {guestSubmissionAuthorization:{path:["method"],equals:"DIRECT_GUEST_FORM"}},
        {guestSubmissionAuthorization:{path:["noticeVersion"],equals:"guest-feedback-v2"}},
        {guestSubmissionAuthorization:{path:["termsVersion"],equals:"feedback-submission-v1"}},
        {guestSubmissionAuthorization:{path:["purposes"],array_contains:["PRIVATE_ANALYTICS"]}},
      ]}],
    sport: { slug: { in: ["volleyball", "beach-volleyball"] } },
    AND: [
      {
        OR: [
          { approvalRequired: false },
          {
            approvedAt: { not: null },
            approvedById: { equals: db.feedback.fields.reviewerId },
          },
        ],
      },
      {
        OR: [
          { analysisJob: null },
          { analysisJob: { moderation: { in: ["UNASSESSED", "ALLOW"] } } },
        ],
      },
    ],
  };
}
