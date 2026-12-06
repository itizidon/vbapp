import { Field, ID, Int, Float, ObjectType, registerEnumType, GraphQLISODateTime } from '@nestjs/graphql';
import { FeedbackStatus, MatchStatus, MatchParticipationStatus } from '@prisma/client';
registerEnumType(MatchStatus,{name:'MatchStatus'}); registerEnumType(FeedbackStatus,{name:'FeedbackStatus'});

@ObjectType() export class UserModel { @Field() onboardingComplete!:boolean; @Field({nullable:true}) birthDate?:string; @Field(()=>Int,{nullable:true}) age?:number; @Field(()=>Int,{nullable:true}) heightInches?:number; @Field(()=>Int,{nullable:true,deprecationReason:"Use heightInches"}) heightCm?:number; @Field({nullable:true}) imageUrl?:string; @Field() aiCoachingEnabled!:boolean; @Field() isPublic!:boolean; @Field(()=>ID) id!:string; @Field() username!:string; @Field() email!:string; @Field() emailVerified!:boolean; @Field(()=>GraphQLISODateTime) createdAt!:Date; @Field(()=>GraphQLISODateTime) updatedAt!:Date; }
@ObjectType() export class MemberModel { @Field(()=>ID) id!:string; @Field() username!:string; }
@ObjectType() export class SkillModel { @Field(()=>ID) id!:string; @Field(()=>ID) sportId!:string; @Field() name!:string; @Field() slug!:string; @Field({nullable:true}) description?:string; @Field() active!:boolean; @Field() requiredForSelfAssessment!:boolean; }
@ObjectType() export class SportModel { @Field(()=>ID) id!:string; @Field() name!:string; @Field() slug!:string; @Field(()=>[SkillModel],{nullable:true}) skills?:SkillModel[]; }
@ObjectType() export class SelfAssessmentRatingModel { @Field(()=>ID) skillId!:string; @Field(()=>Int) rating!:number; @Field(()=>GraphQLISODateTime) updatedAt!:Date; }
@ObjectType() export class SelfAssessmentModel { @Field(()=>ID) id!:string; @Field(()=>ID) userId!:string; @Field(()=>ID) sportId!:string; @Field() overallLevel!:string; @Field(()=>[SelfAssessmentRatingModel]) ratings!:SelfAssessmentRatingModel[]; @Field(()=>GraphQLISODateTime) updatedAt!:Date; }
@ObjectType() export class MatchTeamModel { @Field(()=>ID) id!:string; @Field(()=>ID) matchId!:string; @Field(()=>Int) teamNumber!:number; @Field({nullable:true}) name?:string; @Field(()=>Int,{nullable:true}) score?:number; }
@ObjectType() export class MatchParticipantModel { @Field(()=>MatchParticipationStatus) status!:MatchParticipationStatus; @Field(()=>MemberModel,{nullable:true}) user?:MemberModel; @Field(()=>ID) id!:string; @Field(()=>ID) matchId!:string; @Field(()=>ID,{nullable:true}) teamId?:string; @Field(()=>ID,{nullable:true}) userId?:string; @Field({nullable:true}) guestName?:string; }
@ObjectType() export class MatchModel { @Field(()=>ID) id!:string; @Field(()=>ID) createdById!:string; @Field(()=>ID,{nullable:true}) sportId?:string; @Field(()=>GraphQLISODateTime,{nullable:true}) playedAt?:Date; @Field({nullable:true}) description?:string; @Field(()=>MatchStatus) status!:MatchStatus; @Field(()=>[MatchTeamModel],{nullable:true}) teams?:MatchTeamModel[]; @Field(()=>[MatchParticipantModel],{nullable:true}) participants?:MatchParticipantModel[]; @Field(()=>GraphQLISODateTime) createdAt!:Date; @Field(()=>GraphQLISODateTime) updatedAt!:Date; }
@ObjectType() export class FeedbackRatingModel { @Field(()=>ID) skillId!:string; @Field(()=>Float) rating!:number; @Field({nullable:true}) comment?:string; }
@ObjectType() export class ReviewerSnapshotModel { @Field(()=>ID) skillId!:string; @Field(()=>Int) ratingAtSubmission!:number; @Field(()=>GraphQLISODateTime) sourceRatingUpdatedAt!:Date; @Field(()=>GraphQLISODateTime) capturedAt!:Date; }
@ObjectType() export class FeedbackMatchReference { @Field(()=>ID) id!:string; @Field(()=>GraphQLISODateTime,{nullable:true}) playedAt?:Date; @Field({nullable:true}) description?:string; }
@ObjectType() export class FeedbackModel {
 @Field({nullable:true}) recipientUsername?:string;
 @Field(()=>Boolean) canApproveGuestCommentSharing!:boolean;
 @Field({nullable:true}) pendingAiAllowed?:boolean;
 @Field() privateAnalyticsAllowed!:boolean; @Field() privateCoachingAllowed!:boolean; @Field() publicAnalyticsAllowed!:boolean;
 @Field({nullable:true}) privacyNoticeVersion?:string; @Field({nullable:true}) privacyWithdrawalToken?:string;
 @Field(()=>GraphQLISODateTime,{nullable:true}) privateAnalyticsConsentAt?:Date;
 @Field(()=>GraphQLISODateTime,{nullable:true}) privateCoachingConsentAt?:Date;
 @Field(()=>GraphQLISODateTime,{nullable:true}) publicConsentAt?:Date;
 @Field(()=>[FeedbackMatchReference],{nullable:true}) matches?:FeedbackMatchReference[]; @Field({nullable:true}) reviewerUsername?:string; @Field(()=>GraphQLISODateTime,{nullable:true}) approvedAt?:Date; @Field(()=>GraphQLISODateTime,{nullable:true}) rejectedAt?:Date; @Field({nullable:true}) rejectionReason?:string; @Field(()=>ID) id!:string; @Field(()=>ID) recipientId!:string; @Field(()=>ID,{nullable:true}) reviewerId?:string; @Field(()=>ID) sportId!:string; @Field(()=>ID,{nullable:true}) matchId?:string; @Field({nullable:true}) overallComment?:string; @Field({nullable:true}) guestName?:string; @Field(()=>FeedbackStatus) status!:FeedbackStatus; @Field() analyticsAllowed!:boolean; @Field() evidenceAllowed!:boolean; @Field({nullable:true}) reviewerOverallLevelAtSubmission?:string; @Field(()=>GraphQLISODateTime,{nullable:true}) reviewerSnapshotCapturedAt?:Date; @Field(()=>[FeedbackRatingModel],{nullable:true}) ratings?:FeedbackRatingModel[]; @Field(()=>[ReviewerSnapshotModel],{nullable:true}) reviewerSkillSnapshots?:ReviewerSnapshotModel[]; @Field(()=>GraphQLISODateTime) createdAt!:Date; @Field(()=>GraphQLISODateTime) updatedAt!:Date; }
@ObjectType() export class GuestInvitePayload { @Field(()=>ID,{nullable:true}) linkId?:string; @Field() token!:string; @Field(()=>GraphQLISODateTime) expiresAt!:Date; }
@ObjectType() export class AverageSkillRating { @Field(()=>ID) skillId!:string; @Field() average!:number; @Field(()=>Int) count!:number; }
@ObjectType() export class FeedbackCount { @Field(()=>Int) count!:number; }
@ObjectType() export class SkillRatingPoint { @Field(()=>ID) skillId!:string; @Field(()=>GraphQLISODateTime) period!:Date; @Field() average!:number; @Field(()=>Int) count!:number; }
@ObjectType() export class SelfVsPeerRating { @Field(()=>ID) skillId!:string; @Field({nullable:true}) selfRating?:number; @Field({nullable:true}) peerAverage?:number; @Field(()=>Int) peerCount!:number; }
@ObjectType() export class SportFeedbackSummary { @Field(()=>ID) sportId!:string; @Field(()=>Int) feedbackCount!:number; @Field() averageRating!:number; }

@ObjectType() export class PlayerDirectoryModel { @Field(()=>ID) id!:string; @Field() username!:string; @Field() isPublic!:boolean; }
