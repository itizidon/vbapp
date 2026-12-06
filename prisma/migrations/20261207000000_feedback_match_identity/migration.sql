BEGIN;
SET LOCAL lock_timeout='5s';
-- Lock both association paths while installing the canonical key. No source/rating edits.
LOCK TABLE "Feedback", "FeedbackMatch" IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE "FeedbackMatchClaim" (
 "reviewerKey" TEXT NOT NULL, "recipientId" TEXT NOT NULL, "matchId" UUID NOT NULL,
 "feedbackId" UUID, "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "FeedbackMatchClaim_pkey" PRIMARY KEY ("reviewerKey","recipientId","matchId"),
 CONSTRAINT "FeedbackMatchClaim_matchId_fkey" FOREIGN KEY("matchId") REFERENCES "Match"(id) ON DELETE CASCADE
);
-- feedbackId is a tombstone reference, intentionally not cascading on feedback retention deletion.
CREATE INDEX "FeedbackMatchClaim_feedbackId_idx" ON "FeedbackMatchClaim"("feedbackId");
CREATE INDEX "FeedbackMatchClaim_recipientId_idx" ON "FeedbackMatchClaim"("recipientId");
CREATE FUNCTION feedback_match_reviewer_key(f "Feedback") RETURNS text LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN f."reviewerId" IS NOT NULL THEN 'registered:'||f."reviewerId"
 WHEN f."guestInviteNonce" IS NOT NULL AND f."guestSubmissionAuthorization"->>'reviewSessionId'=f."guestInviteNonce"::text
 THEN 'guest-session:'||f."guestInviteNonce"::text ELSE NULL END
$$;
-- One canonical reservation per existing group. Every original duplicate is preserved.
INSERT INTO "FeedbackMatchClaim"("reviewerKey","recipientId","matchId","feedbackId","createdAt")
 SELECT DISTINCT ON (key,"recipientId","matchId") key,"recipientId","matchId",id,"createdAt" FROM (
 SELECT feedback_match_reviewer_key(f) AS key,f."recipientId",a."matchId",f.id,f."createdAt"
 FROM "Feedback" f JOIN (
  SELECT id AS "feedbackId","matchId" FROM "Feedback" WHERE "matchId" IS NOT NULL
  UNION SELECT "feedbackId","matchId" FROM "FeedbackMatch"
 ) a ON a."feedbackId"=f.id
 ) scopes WHERE key IS NOT NULL ORDER BY key,"recipientId","matchId","createdAt",id;
CREATE FUNCTION reserve_feedback_match(fid uuid, mid uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE f "Feedback"; key text; owner uuid;
BEGIN
 IF current_setting('bvbtips.identity_cleanup',true)='on' THEN RETURN; END IF;
 SELECT * INTO f FROM "Feedback" WHERE id=fid;
 key:=feedback_match_reviewer_key(f);
 IF key IS NULL OR mid IS NULL THEN RETURN; END IF;
 INSERT INTO "FeedbackMatchClaim"("reviewerKey","recipientId","matchId","feedbackId") VALUES(key,f."recipientId",mid,fid) ON CONFLICT DO NOTHING;
 SELECT "feedbackId" INTO owner FROM "FeedbackMatchClaim" WHERE "reviewerKey"=key AND "recipientId"=f."recipientId" AND "matchId"=mid;
 IF owner IS DISTINCT FROM fid THEN
  RAISE EXCEPTION 'A logical review already exists for this match' USING ERRCODE='23505',CONSTRAINT='FeedbackMatchClaim_pkey',DETAIL='matchId='||mid::text;
 END IF;
END $$;
CREATE FUNCTION feedback_match_claim_changed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE mid uuid;
BEGIN
 IF TG_TABLE_NAME='FeedbackMatch' THEN
  IF TG_OP='UPDATE' AND (OLD."feedbackId",OLD."matchId") IS NOT DISTINCT FROM (NEW."feedbackId",NEW."matchId") THEN RETURN NEW; END IF;
  PERFORM reserve_feedback_match(NEW."feedbackId",NEW."matchId");
 ELSE
  -- Historical noncanonical duplicates remain editable and withdrawable when identity/scope stay fixed.
  IF TG_OP='UPDATE' AND (feedback_match_reviewer_key(OLD),OLD."recipientId",OLD."matchId") IS NOT DISTINCT FROM (feedback_match_reviewer_key(NEW),NEW."recipientId",NEW."matchId") THEN RETURN NEW; END IF;
  PERFORM reserve_feedback_match(NEW.id,NEW."matchId");
  FOR mid IN SELECT "matchId" FROM "FeedbackMatch" WHERE "feedbackId"=NEW.id ORDER BY "matchId" LOOP PERFORM reserve_feedback_match(NEW.id,mid); END LOOP;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER feedback_match_claim_insert AFTER INSERT ON "Feedback" FOR EACH ROW EXECUTE FUNCTION feedback_match_claim_changed();
CREATE TRIGGER feedback_match_claim_update AFTER UPDATE OF "matchId","reviewerId","recipientId","guestSubmissionAuthorization","guestInviteNonce" ON "Feedback" FOR EACH ROW EXECUTE FUNCTION feedback_match_claim_changed();
CREATE TRIGGER feedback_match_join_claim AFTER INSERT OR UPDATE ON "FeedbackMatch" FOR EACH ROW EXECUTE FUNCTION feedback_match_claim_changed();
-- Keep an existing logical identity stable. Normal edit/approval/status changes are unaffected.
CREATE FUNCTION protect_feedback_match_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF current_setting('bvbtips.identity_cleanup',true)='on' THEN RETURN NEW; END IF;
 IF (feedback_match_reviewer_key(OLD),OLD."recipientId") IS DISTINCT FROM (feedback_match_reviewer_key(NEW),NEW."recipientId")
 AND (OLD."matchId" IS NOT NULL OR EXISTS(SELECT 1 FROM "FeedbackMatch" WHERE "feedbackId"=OLD.id))
 THEN RAISE EXCEPTION 'Match feedback identity cannot be reassigned' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER feedback_match_identity_stable BEFORE UPDATE OF "reviewerId","recipientId","guestSubmissionAuthorization","guestInviteNonce" ON "Feedback" FOR EACH ROW EXECUTE FUNCTION protect_feedback_match_identity();
COMMIT;
