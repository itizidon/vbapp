import {FeedbackMatchConflict,MatchPersonalFeedbackPage} from "./match-identity";
import {BulkDecisionResult} from "../common/bulk-decisions";
import { OptionalGqlAuthGuard } from "../common/optional-gql-auth.guard";
import { ApprovalPreviewModel, PendingApprovalsPage } from "./approval.models";
import { FeedbackInvitationModel } from "./invitation.models";
import {
  Field, ObjectType,
  Args,
  ID,
  Int,
  GraphQLISODateTime,
  Mutation,
  Query,
  Resolver,
  ResolveField,
  Parent,
} from "@nestjs/graphql";
import { FeedbackStatus, FeedbackReviewMode } from "@prisma/client";
import { SubmitFeedbackRequestInput } from "./request.models";
import { UseGuards } from "@nestjs/common";
import { FeedbackService } from "./feedback.service";
import {
  FeedbackModel,
  FeedbackMatchReference,
  GuestInvitePayload,
  MemberModel,
} from "../common/models";
import {
  SubmitFeedbackInput,
  SubmitGuestFeedbackInput,
  UpdateFeedbackInput,
} from "../common/inputs";
import { GqlAuthGuard } from "../common/gql-auth.guard";
import { AuthUser, CurrentUser } from "../common/current-user.decorator";
@ObjectType()
class PersonalMatchFeedbackPage extends MatchPersonalFeedbackPage {
 @Field(()=>[FeedbackModel]) items!:FeedbackModel[];
}
@Resolver(() => FeedbackModel)
export class FeedbackResolver {
  constructor(private s: FeedbackService) {}
  @UseGuards(GqlAuthGuard)
  @ResolveField(()=>Boolean) canApproveGuestCommentSharing(@Parent() row:any,@CurrentUser() u?:AuthUser) {
    return u?this.s.guestSharingAvailable(u.id,row.id):false;
  }
  @UseGuards(GqlAuthGuard)
  @Mutation(()=>FeedbackModel) approveGuestCommentSharing(@CurrentUser() u:AuthUser,@Args("feedbackId",{type:()=>ID}) id:string) {
    return this.s.approveGuestSharing(u.id,id);
  }
  @UseGuards(GqlAuthGuard)
  @Query(()=>[FeedbackMatchConflict]) myMatchFeedbackConflicts(@CurrentUser() u:AuthUser,@Args("recipientId",{type:()=>ID}) recipient:string,@Args("matchIds",{type:()=>[ID]}) ids:string[]){return this.s.conflicts(u.id,recipient,ids);}
  @UseGuards(GqlAuthGuard)
  @Query(()=>PersonalMatchFeedbackPage) myMatchFeedback(@CurrentUser() u:AuthUser,@Args("matchId",{type:()=>ID}) matchId:string,@Args("direction") direction:string,@Args("cursor",{type:()=>ID,nullable:true}) cursor?:string){return this.s.personalMatchPage(u.id,matchId,direction,cursor);}
  @ResolveField(() => [FeedbackMatchReference]) matches(@Parent() row: any) {
    return row.matchId
      ? [row.match ?? { id: row.matchId }]
      : (row.associatedMatches ?? []).map((r: any) => r.match);
  }
  @UseGuards(OptionalGqlAuthGuard)
  @Mutation(() => GuestInvitePayload)
  startGuestReviewSession(
    @Args("token") token: string,
    @Args("completedSubmissionId", { type: () => ID })
    completedSubmissionId: string,
  ) {
    return this.s.startGuestReviewSession(token, completedSubmissionId);
  }
  @UseGuards(OptionalGqlAuthGuard)
  @Mutation(() => [FeedbackModel])
  submitFeedbackRequest(
    @Args("input") input: SubmitFeedbackRequestInput,
    @CurrentUser() u?: AuthUser,
  ) {
    return this.s.submitRequest(input, u?.id);
  }
  @UseGuards(OptionalGqlAuthGuard)
  @Query(() => [MemberModel])
  feedbackReviewers(
    @Args("search") search: string,
    @Args("token", { nullable: true }) token?: string,
    @Args("recipientId", { type: () => ID, nullable: true })
    recipientId?: string,
    @CurrentUser() u?: AuthUser,
  ) {
    return this.s.reviewerSuggestions(u?.id, search, token, recipientId);
  }
  @UseGuards(OptionalGqlAuthGuard)
  @Query(() => FeedbackInvitationModel) feedbackInvitation(
    @Args("token") token: string,
    @CurrentUser() u?:AuthUser,
  ) {
    return this.s.invitation(token,u?.id);
  }
  @UseGuards(GqlAuthGuard) @Mutation(() => FeedbackModel) submitFeedback(
    @CurrentUser() u: AuthUser,
    @Args("input") i: SubmitFeedbackInput,
  ) {
    return this.s.submit(u.id, i);
  }
  @UseGuards(OptionalGqlAuthGuard)
  @Mutation(() => FeedbackModel)
  submitGuestFeedback(
    @Args("input") i: SubmitGuestFeedbackInput,
    @CurrentUser() u?: AuthUser,
  ) {
    return this.s.submitGuest(i, u?.id);
  }
  @UseGuards(GqlAuthGuard)
  @Mutation(() => GuestInvitePayload)
  createGuestFeedbackInvite(
    @CurrentUser() u: AuthUser,
    @Args("recipientId", { type: () => ID }) r: string,
    @Args("sportId", { type: () => ID }) s: string,
    @Args("matchId", { type: () => ID, nullable: true }) m?: string,
    @Args("assignedReviewerId", { type: () => ID, nullable: true })
    reviewer?: string,
    @Args("matchIds", { type: () => [ID], nullable: true }) matchIds?: string[],
    @Args("reviewMode", {
      type: () => FeedbackReviewMode,
      defaultValue: FeedbackReviewMode.INDIVIDUAL_MATCHES,
    })
    mode?: FeedbackReviewMode,
  ) {
    return this.s.invite(u.id, r, s, m, reviewer, matchIds, mode);
  }
  @UseGuards(GqlAuthGuard)
  @Query(() => Int)
  myPendingApprovalCount(@CurrentUser() u: AuthUser) {
    return this.s.pendingApprovalCount(u.id);
  }
  @UseGuards(GqlAuthGuard)
  @Query(() => [ApprovalPreviewModel])
  myRecentPendingApprovals(@CurrentUser() u: AuthUser) {
    return this.s.recentPendingApprovals(u.id);
  }
  @UseGuards(GqlAuthGuard)
  @Query(() => PendingApprovalsPage)
  myFeedbackApprovals(
    @CurrentUser() u: AuthUser,
    @Args("status", {
      type: () => FeedbackStatus,
      defaultValue: FeedbackStatus.PENDING,
    })
    status: FeedbackStatus,
    @Args("cursor", { type: () => ID, nullable: true }) cursor?: string,
  ) {
    return this.s.approvals(u.id, status, cursor);
  }
  @UseGuards(GqlAuthGuard)
  @Query(() => PendingApprovalsPage)
  myPendingFeedbackApprovals(
    @CurrentUser() u: AuthUser,
    @Args("cursor", { type: () => ID, nullable: true }) cursor?: string,
  ) {
    return this.s.pendingApprovals(u.id, cursor);
  }
  @UseGuards(GqlAuthGuard)
  @Mutation(()=>[BulkDecisionResult]) bulkApproveFeedback(@CurrentUser() u:AuthUser,@Args("feedbackIds",{type:()=>[ID]}) ids:string[]) {
    return this.s.bulkDecide(u.id,ids,true);
  }
  @UseGuards(GqlAuthGuard)
  @Mutation(()=>[BulkDecisionResult]) bulkRejectFeedback(@CurrentUser() u:AuthUser,@Args("feedbackIds",{type:()=>[ID]}) ids:string[]) {
    return this.s.bulkDecide(u.id,ids,false);
  }
  @UseGuards(GqlAuthGuard)
  @Mutation(() => FeedbackModel)
  approveFeedback(
    @CurrentUser() u: AuthUser,
    @Args("feedbackId", { type: () => ID }) id: string,
  ) {
    return this.s.decide(u.id, id, true);
  }
  @UseGuards(GqlAuthGuard)
  @Mutation(() => FeedbackModel)
  rejectFeedback(
    @CurrentUser() u: AuthUser,
    @Args("feedbackId", { type: () => ID }) id: string,
    @Args("reason", { nullable: true }) reason?: string,
  ) {
    return this.s.decide(u.id, id, false, reason);
  }
  @UseGuards(GqlAuthGuard)
  @Mutation(() => Boolean)
  revokeFeedbackLink(
    @CurrentUser() u: AuthUser,
    @Args("linkId", { type: () => ID }) id: string,
  ) {
    return this.s.revokeLink(u.id, id);
  }
  @UseGuards(GqlAuthGuard) @Mutation(() => FeedbackModel) updateFeedback(
    @CurrentUser() u: AuthUser,
    @Args("input") i: UpdateFeedbackInput,
  ) {
    return this.s.update(u.id, i);
  }
  @UseGuards(GqlAuthGuard) @Mutation(() => FeedbackModel) deleteFeedback(
    @CurrentUser() u: AuthUser,
    @Args("id", { type: () => ID }) id: string,
  ) {
    return this.s.delete(u.id, id);
  }
  @UseGuards(GqlAuthGuard) @Query(() => FeedbackModel) feedback(
    @CurrentUser() u: AuthUser,
    @Args("id", { type: () => ID }) id: string,
  ) {
    return this.s.get(u.id, id);
  }
  @UseGuards(GqlAuthGuard) @Query(() => [FeedbackModel]) receivedFeedback(
    @CurrentUser() u: AuthUser,
    @Args("cursor", { nullable: true }) c?: string,
    @Args("matchOnly", { type: () => Boolean, nullable: true })
    matchOnly?: boolean,
    @Args("createdFrom", { type: () => GraphQLISODateTime, nullable: true })
    from?: Date,
    @Args("createdBefore", { type: () => GraphQLISODateTime, nullable: true })
    before?: Date,
    @Args("matchId", { type: () => ID, nullable: true }) matchId?: string,
  ) {
    return this.s.received(u.id, c, matchOnly, from, before, matchId);
  }
  @UseGuards(GqlAuthGuard) @Query(() => [FeedbackModel]) submittedFeedback(
    @CurrentUser() u: AuthUser,
    @Args("cursor", { nullable: true }) c?: string,
    @Args("matchId", { type: () => ID, nullable: true }) matchId?: string,
  ) {
    return this.s.submitted(u.id, c, matchId);
  }
}
