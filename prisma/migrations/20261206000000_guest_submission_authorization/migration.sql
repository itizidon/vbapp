BEGIN;
SET LOCAL lock_timeout='5s';
-- NULL preserves historical provenance; never backfill new disclosure or permission for old guests.
ALTER TABLE "Feedback" ADD COLUMN "guestSubmissionAuthorization" JSONB;
CREATE FUNCTION guest_feedback_purpose(f "Feedback", purpose text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT coalesce(f."reviewerId" IS NULL AND f."guestSubmissionAuthorization"->>'version'='1'
 AND f."guestSubmissionAuthorization"->>'method'='DIRECT_GUEST_FORM'
 AND f."guestSubmissionAuthorization"->>'noticeVersion'='guest-feedback-v2'
 AND f."guestSubmissionAuthorization"->>'termsVersion'='feedback-submission-v1'
 AND f."guestSubmissionAuthorization"->>'noticeId' IS NOT NULL
 AND f."guestSubmissionAuthorization"->>'noticeServedAt' IS NOT NULL
 AND f."guestSubmissionAuthorization"->>'acknowledgedAt' IS NOT NULL
 AND f."guestSubmissionAuthorization"->>'noticeServedAt' <= f."guestSubmissionAuthorization"->>'acknowledgedAt'
 AND f."guestSubmissionAuthorization"->'purposes' ? purpose
 AND (purpose<>'EXTERNAL_AI_COACHING' OR (f."guestSubmissionAuthorization"->>'aiAuthorizedAt' IS NOT NULL AND f."guestSubmissionAuthorization"->>'adultAttested'='true')),false)
$$;
CREATE OR REPLACE FUNCTION feedback_ai_submission_permitted(f "Feedback") RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT coalesce(f."submittedAt" IS NOT NULL AND f."rejectedAt" IS NULL AND
 ((f.status='PUBLISHED' AND (NOT f."approvalRequired" OR feedback_reviewer_approved(f))) OR (f.status='PENDING' AND f."approvalRequired" AND f."reviewerId" IS NOT NULL
 AND f."pendingAiAllowed" AND f."pendingAiConsentAt" IS NOT NULL AND f."pendingAiNoticeVersion"='pending-ai-disclosure-v1'))
 AND ((f."reviewerId" IS NULL AND guest_feedback_purpose(f,'EXTERNAL_AI_COACHING')) OR
 ((f."reviewerId" IS NOT NULL OR f."guestSubmissionAuthorization" IS NULL) AND f."privateAnalyticsAllowed" AND f."privateAnalyticsConsentAt" IS NOT NULL AND f."privacyNoticeVersion"='feedback-privacy-v1' AND f."privateCoachingAllowed" AND f."privateCoachingConsentAt" IS NOT NULL))
 AND account_feedback_permission(f."recipientId",'allowAiAnalysisOfReceivedFeedback')
 AND (f."reviewerId" IS NULL OR account_feedback_permission(f."reviewerId",'allowAiAnalysisOfWrittenFeedback'))
 AND EXISTS(SELECT 1 FROM "Sport" s WHERE s.id=f."sportId" AND s.slug IN ('volleyball','beach-volleyball')),false)
$$;
-- Private numerical analytics remain separate from external AI permission.
ALTER FUNCTION feedback_private_analytics_eligible("Feedback") RENAME TO feedback_private_analytics_legacy_eligible;
CREATE FUNCTION feedback_private_analytics_eligible(f "Feedback") RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT ((f."reviewerId" IS NOT NULL OR f."guestSubmissionAuthorization" IS NULL) AND feedback_private_analytics_legacy_eligible(f)) OR
 (guest_feedback_purpose(f,'PRIVATE_ANALYTICS') AND f.status='PUBLISHED' AND f."rejectedAt" IS NULL
 AND EXISTS(SELECT 1 FROM "Sport" s WHERE s.id=f."sportId" AND s.slug IN ('volleyball','beach-volleyball'))
 AND NOT EXISTS(SELECT 1 FROM "FeedbackAnalysisJob" j WHERE j."feedbackId"=f.id AND j.moderation NOT IN ('ALLOW','UNASSESSED')))
$$;
-- Rebind the numerical view to the wrapper; preserve source records, flags and all rating history.
CREATE OR REPLACE VIEW "PrivateAnalyticsEligibleFeedback" AS SELECT f.* FROM "Feedback" f WHERE feedback_private_analytics_eligible(f);
-- Changes revoke queued provider access and invalidate mixed profiles/answers through the existing machinery.
CREATE TRIGGER feedback_guest_authorization_changed AFTER UPDATE OF "guestSubmissionAuthorization" ON "Feedback"
 FOR EACH ROW WHEN (OLD."guestSubmissionAuthorization" IS DISTINCT FROM NEW."guestSubmissionAuthorization") EXECUTE FUNCTION feedback_analysis_changed();
CREATE FUNCTION guest_feedback_authorization_invalidate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM invalidate_feedback_profile(NEW."recipientId",NEW."sportId");
 UPDATE "AiCoachTurn" SET status='FAILED',"errorCode"='OUTDATED' WHERE "userId"=NEW."recipientId";
 RETURN NULL;
END $$;
CREATE TRIGGER feedback_guest_authorization_cache AFTER UPDATE OF "guestSubmissionAuthorization" ON "Feedback"
 FOR EACH ROW WHEN (OLD."guestSubmissionAuthorization" IS DISTINCT FROM NEW."guestSubmissionAuthorization") EXECUTE FUNCTION guest_feedback_authorization_invalidate();
COMMIT;
