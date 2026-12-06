BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE "PrivacyPreferenceEvent" (
 id UUID PRIMARY KEY, "clerkUserId" TEXT NOT NULL,"preferenceKey" TEXT NOT NULL,
 "previousValue" BOOLEAN NOT NULL,"newValue" BOOLEAN NOT NULL,"changedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "policyVersion" TEXT NOT NULL DEFAULT '1',source TEXT NOT NULL DEFAULT 'ACCOUNT_SETTINGS',"requestId" UUID NOT NULL,status TEXT NOT NULL DEFAULT 'PENDING',
 CONSTRAINT "PrivacyPreferenceEvent_status_check" CHECK(status IN ('PENDING','APPLIED','FAILED')),
 CONSTRAINT "PrivacyPreferenceEvent_key_check" CHECK("preferenceKey" IN ('showApprovedFeedback','showPublicSkillRatings','allowAiAnalysisOfReceivedFeedback','allowAiAnalysisOfWrittenFeedback'))
);
CREATE UNIQUE INDEX "PrivacyPreferenceEvent_clerkUserId_requestId_preferenceKey_key" ON "PrivacyPreferenceEvent"("clerkUserId","requestId","preferenceKey");
CREATE INDEX "PrivacyPreferenceEvent_clerkUserId_preferenceKey_changedAt_idx" ON "PrivacyPreferenceEvent"("clerkUserId","preferenceKey","changedAt");
ALTER TABLE "Feedback" ADD COLUMN "authorCommentSharingAllowed" BOOLEAN NOT NULL DEFAULT false,
 ADD COLUMN "recipientSharingAuthorizedAt" TIMESTAMPTZ(6);
-- This audit projection can DENY work but is never sufficient to authorize a provider call:
-- application boundaries also fetch live Clerk private metadata. No historical grants are inferred.
CREATE FUNCTION account_feedback_permission(uid text, key text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT coalesce((SELECT status='APPLIED' AND "newValue" FROM "PrivacyPreferenceEvent"
 WHERE "clerkUserId"=uid AND "preferenceKey"=key ORDER BY "changedAt" DESC,id DESC LIMIT 1),false)
$$;
CREATE OR REPLACE FUNCTION feedback_ai_submission_permitted(f "Feedback") RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT coalesce(f."submittedAt" IS NOT NULL AND f."rejectedAt" IS NULL AND
 ((f.status='PUBLISHED' AND (NOT f."approvalRequired" OR feedback_reviewer_approved(f))) OR (f.status='PENDING' AND f."approvalRequired" AND f."reviewerId" IS NOT NULL
 AND f."pendingAiAllowed" AND f."pendingAiConsentAt" IS NOT NULL AND f."pendingAiNoticeVersion"='pending-ai-disclosure-v1'))
 AND f."privateAnalyticsAllowed" AND f."privateAnalyticsConsentAt" IS NOT NULL AND f."privacyNoticeVersion"='feedback-privacy-v1'
 AND f."privateCoachingAllowed" AND f."privateCoachingConsentAt" IS NOT NULL
 AND account_feedback_permission(f."recipientId",'allowAiAnalysisOfReceivedFeedback')
 AND (f."reviewerId" IS NULL OR account_feedback_permission(f."reviewerId",'allowAiAnalysisOfWrittenFeedback'))
 AND EXISTS(SELECT 1 FROM "Sport" s WHERE s.id=f."sportId" AND s.slug IN ('volleyball','beach-volleyball')),false)
$$;
-- Non-destructive rollout: restrict only ineligible AI work and retain source/derived records.
-- These SKIPPED jobs also track artifacts awaiting a separately previewed retention cleanup.
UPDATE "FeedbackAnalysisJob" j SET status='SKIPPED',generation=generation+1,"leaseToken"=NULL,"leaseUntil"=NULL,"errorCode"='PRIVACY_CLEANUP_PENDING'
 FROM "Feedback" f WHERE f.id=j."feedbackId" AND NOT feedback_analysis_eligible(f);
UPDATE "PlayerFeedbackAnalysisProfile" p SET stale=true,revision=revision+1,"invalidatedAt"=CURRENT_TIMESTAMP
 WHERE NOT account_feedback_permission(p."userId",'allowAiAnalysisOfReceivedFeedback') OR EXISTS(
 SELECT 1 FROM "Feedback" f WHERE f."recipientId"=p."userId" AND f."sportId"=p."sportId" AND NOT feedback_analysis_eligible(f));
UPDATE "AiCoachTurn" t SET "errorCode"='OUTDATED',status='FAILED'
 WHERE NOT account_feedback_permission(t."userId",'allowAiAnalysisOfReceivedFeedback') OR EXISTS(
 SELECT 1 FROM "PlayerFeedbackAnalysisProfile" p WHERE p."userId"=t."userId" AND p.stale);
COMMIT;
