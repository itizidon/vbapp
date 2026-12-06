import {
  Args,
  Field,
  Float,
  ID,
  Int,
  ObjectType,
  Query,
  Resolver,
} from "@nestjs/graphql";
import { ForbiddenException, UseGuards } from "@nestjs/common";
import { isUUID } from "class-validator";
import { PrismaService } from "../prisma/prisma.service";
import { ClerkUserService } from "../auth/clerk/users";
import { CurrentUser, AuthUser } from "../common/current-user.decorator";
import { GqlAuthGuard } from "../common/gql-auth.guard";
import { FeedbackPrivacyPolicyService } from "./policy";
@ObjectType()
class SharedSkillRating {
  @Field(() => ID) skillId!: string;
  @Field() name!: string;
  @Field(() => Float) rating!: number;
}
@ObjectType()
class SharedComment {
  @Field(() => ID) id!: string;
  @Field({nullable:true}) guestDisplayName?:string;
  @Field() recipientUsername!: string;
  @Field({ nullable: true }) overallComment?: string;
  @Field(() => [SharedSkillComment]) skills!: SharedSkillComment[];
}
@ObjectType()
class SharedSkillComment {
  @Field() name!: string;
  @Field() comment!: string;
}
@ObjectType()
class SharedCommentPage {
  @Field(() => [SharedComment]) items!: SharedComment[];
  @Field(() => ID, { nullable: true }) nextCursor?: string;
}
@Resolver()
@UseGuards(GqlAuthGuard)
export class FeedbackPublicPrivacyResolver {
  constructor(
    private db: PrismaService,
    private users: ClerkUserService,
  ) {}
  @Query(() => [SharedSkillRating]) async publicPlayerSkillRatings(
    @CurrentUser() u: AuthUser,
    @Args("userId", { type: () => ID }) id: string,
    @Args("sportId", { type: () => ID }) sportId: string,
  ) {
    if (!isUUID(sportId)) return [];
    const policy = new FeedbackPrivacyPolicyService(this.db, this.users);
    if (!(await policy.canShowRatings(u.id, id))) return [];
    const ratings = await this.db.playerInternalRating.findMany({
      where: { userId: id, skill: { sportId, active: true } },
      include: { skill: true },
      orderBy: { skill: { name: "asc" } },
    });
    if (!(await policy.canShowRatings(u.id, id))) return [];
    return ratings.map((r) => ({
      skillId: r.skillId,
      name: r.skill.name,
      rating: Number(r.currentRating),
    }));
  }
  @Query(() => SharedCommentPage) async matchFeedbackComments(
    @CurrentUser() u: AuthUser,
    @Args("matchId", { type: () => ID }) matchId: string,
    @Args("cursor", { type: () => ID, nullable: true }) cursor?: string,
  ) {
    if (!isUUID(matchId) || (cursor && !isUUID(cursor)))
      throw new ForbiddenException("Match comments unavailable");
    const match = await this.db.match.findFirst({
      where: {
        id: matchId,
        OR: [
          { createdById: u.id },
          { participants: { some: { userId: u.id, status: "ACCEPTED" } } },
        ],
      },
    });
    if (!match) throw new ForbiddenException("Match comments unavailable");
    // Filter structural permission before keyset paging; live account filters can yield a sparse page.
    const rows = await this.db.feedback.findMany({
      where: {
        status: "PUBLISHED",
        AND:[{OR:[{reviewerId:null},{authorCommentSharingAllowed:true}]}],
        recipientSharingAuthorizedAt: { not: null },
        ...(cursor ? { id: { gt: cursor } } : {}),
        OR: [{ matchId }, { associatedMatches: { some: { matchId } } }],
      },
      include: { ratings: { include: { skill: true } }, analysisJob: true },
      orderBy: { id: "asc" },
      take: 11,
    });
    const policy = new FeedbackPrivacyPolicyService(this.db, this.users),
      items = [];
    for (const row of rows.slice(0, 10))
      if (await policy.canDisplayFeedbackToViewer(row, u.id, matchId)) {
        const name =
          (await this.users.getUsersByIds([row.recipientId])).get(
            row.recipientId,
          )?.username ?? "Player";
        items.push({
          id: row.id,
          recipientUsername: name,
          guestDisplayName:row.reviewerId?null:(row.guestName||"Guest reviewer"),
          overallComment: row.overallComment,
          skills: row.ratings
            .filter((r) => !!r.comment)
            .map((r) => ({ name: r.skill.name, comment: r.comment! })),
        });
      }
    return { items, nextCursor: rows.length > 10 ? rows[9].id : null };
  }
}
