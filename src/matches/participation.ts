import { BadRequestException, HttpException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
export function participationFor(actor: string, userId?: string) {
  return userId && userId !== actor
    ? { status: "PENDING" as const, invitedById: actor }
    : { status: "ACCEPTED" as const };
}
export async function lockMatch(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM "Match" WHERE id=${id}::uuid FOR UPDATE`;
}
/** Serialize each inviter's budget across replicas. Counts include canceled invitations. */
export async function invitationBudget(
  tx: Prisma.TransactionClient,
  actor: string,
  invitees: string[],
) {
  if (!invitees.length) return;
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${"match-invitations:" + actor}))`;
  const since = new Date(Date.now() - 3600000);
  if (
    (await tx.matchParticipant.count({
      where: { invitedById: actor, createdAt: { gte: since } },
    })) +
      invitees.length >
    50
  )
    throw new HttpException("Invitation limit reached. Try again later.", 429);
  for (const userId of invitees)
    if (
      (await tx.matchParticipant.count({
        where: { invitedById: actor, userId, createdAt: { gte: since } },
      })) >= 10
    )
      throw new HttpException(
        "This player has received too many invitations from you. Try again later.",
        429,
      );
}
export function editableParticipation(status: string) {
  if (!["PENDING", "ACCEPTED"].includes(status))
    throw new BadRequestException(
      "This invitation was declined or canceled. It cannot be resent or reassigned.",
    );
}
