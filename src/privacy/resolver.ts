import { UseGuards } from "@nestjs/common";
import {
  Args,
  Field,
  InputType,
  Int,
  Mutation,
  ObjectType,
  Query,
  Resolver,
} from "@nestjs/graphql";
import { IsBoolean, IsOptional, IsUUID, IsInt, Min } from "class-validator";
import { GqlAuthGuard } from "../common/gql-auth.guard";
import { CurrentUser, AuthUser } from "../common/current-user.decorator";
import { FeedbackPrivacyPreferencesService } from "./service";
@ObjectType()
export class FeedbackPrivacyPreferencesModel {
  @Field() showApprovedFeedback!: boolean;
  @Field() showPublicSkillRatings!: boolean;
  @Field() allowAiAnalysisOfReceivedFeedback!: boolean;
  @Field() allowAiAnalysisOfWrittenFeedback!: boolean;
  @Field({ nullable: true }) updatedAt?: string;
}
@ObjectType()
export class CoachingPrivacyStatusModel {
  @Field() code!: string;
  @Field() message!: string;
  @Field() canReapplySavedChoices!: boolean;
}
@InputType()
export class UpdateFeedbackPrivacyPreferencesInput {
  @Field(() => Int, { nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  reviewNoticeVersion?: number;
  @Field({ nullable: true })
  @IsOptional()
  @IsBoolean()
  showApprovedFeedback?: boolean;
  @Field({ nullable: true })
  @IsOptional()
  @IsBoolean()
  showPublicSkillRatings?: boolean;
  @Field({ nullable: true })
  @IsOptional()
  @IsBoolean()
  allowAiAnalysisOfReceivedFeedback?: boolean;
  @Field({ nullable: true })
  @IsOptional()
  @IsBoolean()
  allowAiAnalysisOfWrittenFeedback?: boolean;
  @Field({ nullable: true }) @IsOptional() @IsUUID() requestId?: string;
}
@ObjectType()
export class FeedbackPrivacyNoticeModel {
  @Field(() => Int) version!: number;
  @Field({ nullable: true }) reviewedAt?: string;
  @Field({ nullable: true }) dismissedAt?: string;
  @Field() shouldShow!: boolean;
  @Field(() => FeedbackPrivacyPreferencesModel)
  preferences!: FeedbackPrivacyPreferencesModel;
}
@Resolver()
@UseGuards(GqlAuthGuard)
export class FeedbackPrivacyPreferencesResolver {
  constructor(private service: FeedbackPrivacyPreferencesService) {}
  @Query(() => FeedbackPrivacyNoticeModel) myFeedbackPrivacyNotice(
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.notice(u.id);
  }
  @Mutation(() => FeedbackPrivacyNoticeModel) dismissFeedbackPrivacyNotice(
    @CurrentUser() u: AuthUser,
    @Args("version", { type: () => Int }) version: number,
  ) {
    return this.service.dismissNotice(u.id, version);
  }
  @Query(() => FeedbackPrivacyPreferencesModel) myFeedbackPrivacyPreferences(
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.get(u.id);
  }
  @Query(() => CoachingPrivacyStatusModel) myCoachingPrivacyStatus(
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.coachingStatus(u.id);
  }
  @Mutation(() => FeedbackPrivacyPreferencesModel)
  updateFeedbackPrivacyPreferences(
    @CurrentUser() u: AuthUser,
    @Args("input") input: UpdateFeedbackPrivacyPreferencesInput,
  ) {
    return this.service.update(u.id, input);
  }
}
