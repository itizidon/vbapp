-- Established historical associations remain confirmed; no rows or history are removed.
BEGIN;
CREATE TYPE "MatchParticipationStatus" AS ENUM ('PENDING','ACCEPTED','DECLINED','CANCELED');
ALTER TABLE "MatchParticipant"
  ADD COLUMN "status" "MatchParticipationStatus" NOT NULL DEFAULT 'ACCEPTED',
  ADD COLUMN "invitedById" TEXT,
  ADD COLUMN "respondedAt" TIMESTAMPTZ(6),
  ADD COLUMN "canceledAt" TIMESTAMPTZ(6),
  ADD COLUMN "notificationReadAt" TIMESTAMPTZ(6);
ALTER TABLE "MatchParticipant" ADD CONSTRAINT "MatchParticipant_invitation_scope_check" CHECK (
  ("userId" IS NOT NULL OR (status='ACCEPTED' AND "invitedById" IS NULL))
  AND (status='ACCEPTED' OR ("userId" IS NOT NULL AND "invitedById" IS NOT NULL))
);
CREATE INDEX "MatchParticipant_userId_status_createdAt_id_idx" ON "MatchParticipant"("userId",status,"createdAt",id);
CREATE INDEX "MatchParticipant_invitedById_createdAt_idx" ON "MatchParticipant"("invitedById","createdAt");
COMMIT;
