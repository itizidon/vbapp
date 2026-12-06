import { MatchParticipationStatus } from "@prisma/client";
import {
  Field,
  ID,
  Int,
  ObjectType,
  registerEnumType,
  GraphQLISODateTime,
} from "@nestjs/graphql";
registerEnumType(MatchParticipationStatus, {
  name: "MatchParticipationStatus",
});
@ObjectType()
export class MatchInvitationTeam {
  @Field(() => Int) teamNumber!: number;
  @Field(() => Int, { nullable: true }) score?: number;
}
@ObjectType()
export class MatchInvitationSummary {
  @Field(() => ID) id!: string;
  @Field(() => GraphQLISODateTime, { nullable: true }) playedAt?: Date;
  @Field({ nullable: true }) description?: string;
  @Field({ nullable: true }) sportName?: string;
  @Field(() => [MatchInvitationTeam]) teams!: MatchInvitationTeam[];
}
@ObjectType()
export class MatchInvitationModel {
  @Field(() => ID) id!: string;
  @Field() type!: string;
  @Field(() => ID) matchId!: string;
  @Field(() => ID) inviterId!: string;
  @Field(() => ID) inviteeId!: string;
  @Field() inviterUsername!: string;
  @Field(() => MatchParticipationStatus) status!: MatchParticipationStatus;
  @Field(() => Int, { nullable: true }) teamNumber?: number;
  @Field(() => GraphQLISODateTime) createdAt!: Date;
  @Field(() => GraphQLISODateTime, { nullable: true }) respondedAt?: Date;
  @Field(() => GraphQLISODateTime, { nullable: true }) canceledAt?: Date;
  @Field(() => GraphQLISODateTime, { nullable: true }) readAt?: Date;
  @Field(() => MatchInvitationSummary) match!: MatchInvitationSummary;
}
@ObjectType()
export class MatchInvitationPage {
  @Field(() => Int) totalCount!: number;
  @Field(() => [MatchInvitationModel]) items!: MatchInvitationModel[];
  @Field(() => ID, { nullable: true }) nextCursor?: string;
}
