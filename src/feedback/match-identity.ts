import { BadRequestException, ConflictException } from "@nestjs/common";
import {
  Field,
  ID,
  Int,
  ObjectType,
  GraphQLISODateTime,
} from "@nestjs/graphql";
import { Prisma, PrismaClient } from "@prisma/client";
import { isUUID } from "class-validator";
@ObjectType()
export class FeedbackMatchConflict {
  @Field(() => ID) matchId!: string;
  @Field(() => ID, { nullable: true }) feedbackId?: string | null;
  @Field() canView!: boolean;
  @Field(() => String, { nullable: true }) description?: string | null;
  @Field(() => GraphQLISODateTime, { nullable: true }) playedAt?: Date | null;
}
@ObjectType()
export class MatchPersonalFeedbackPage {
  @Field(() => Int) totalCount!: number;
  @Field(() => ID, { nullable: true }) nextCursor?: string | null;
  // FeedbackModel is assigned below through a separate resolver return model to avoid decorator cycles.
}
type Db = PrismaClient | Prisma.TransactionClient;
export function matchScope(ids: string[]) {
  if (ids.length > 100 || ids.some((id) => !isUUID(id)))
    throw new BadRequestException("Select at most 100 valid matches");
  return [...new Set(ids)];
}
export async function reviewConflicts(
  db: Db,
  actor: string,
  recipientId: string,
  ids: string[],
): Promise<FeedbackMatchConflict[]> {
  const claims = await db.feedbackMatchClaim.findMany({
    where: {
      reviewerKey: `registered:${actor}`,
      recipientId,
      matchId: { in: matchScope(ids) },
    },
  });
  const rows = await db.feedback.findMany({
    where: {
      id: { in: claims.flatMap((c) => (c.feedbackId ? [c.feedbackId] : [])) },
      reviewerId: actor,
    },
    select: { id: true },
  });
  const owned = new Set(rows.map((r) => r.id));
  const matches = await db.match.findMany({
    where: { id: { in: claims.map((c) => c.matchId) } },
    select: { id: true, description: true, playedAt: true },
  });
  return claims.map((c) => ({
    matchId: c.matchId,
    feedbackId: c.feedbackId && owned.has(c.feedbackId) ? c.feedbackId : null,
    canView: !!c.feedbackId && owned.has(c.feedbackId),
    description: matches.find((m) => m.id === c.matchId)?.description,
    playedAt: matches.find((m) => m.id === c.matchId)?.playedAt,
  }));
}
export async function assertReviewAvailable(
  db: Db,
  key: string | undefined,
  recipientId: string,
  ids: string[],
  actor?: string,
) {
  if (!key || !ids.length) return;
  const claims = await db.feedbackMatchClaim.findMany({
    where: { reviewerKey: key, recipientId, matchId: { in: ids } },
  });
  if (!claims.length) return;
  if (actor && key === `registered:${actor}`) {
    const conflicts = await reviewConflicts(db, actor, recipientId, ids);
    throw new ConflictException({
      code: "MATCH_FEEDBACK_EXISTS",
      message: `You've already submitted feedback for this player in ${conflicts.length === 1 ? "this match" : "one or more selected matches"}. View your existing review or choose other matches. Conflicting match IDs: ${conflicts.map((c) => c.matchId).join(", ")}`,
      conflicts,
    });
  }
  if (key.startsWith("guest-session:"))
    throw new ConflictException({
      code: "MATCH_FEEDBACK_EXISTS",
      message:
        "This guest review session has already reviewed one or more selected matches. Choose other matches or start an independent guest session.",
      conflicts: claims.map((c) => ({
        matchId: c.matchId,
        feedbackId: null,
        canView: false,
      })),
    });
  // Preparers may not probe another registered author's private review IDs or status.
  throw new ConflictException({
    code: "MATCH_FEEDBACK_UNAVAILABLE",
    message:
      "These match selections cannot be submitted for this reviewer. Ask the reviewer to check their existing approvals, or choose other matches.",
  });
}
export function isMatchClaimConflict(error: unknown) {
  const e = error as {
    code?: string;
    message?: string;
    meta?: { target?: unknown; modelName?: string };
  };
  return (
    e?.code === "P2002" &&
    (/FeedbackMatchClaim/.test(e.message ?? "") ||
      JSON.stringify(e.meta?.target ?? "").includes("reviewerKey") ||
      (e.meta?.target == null &&
        ["Feedback", "FeedbackMatch"].includes(e.meta?.modelName ?? "")))
  );
}
