import {BulkDecisionResult} from "../common/bulk-decisions";
import { UseGuards } from "@nestjs/common";
import { Args, ID, Int, Mutation, Query, Resolver } from "@nestjs/graphql";
import { MatchParticipationStatus } from "@prisma/client";
import { GqlAuthGuard } from "../common/gql-auth.guard";
import { CurrentUser, AuthUser } from "../common/current-user.decorator";
import { MatchInvitationsService } from "./invitations.service";
import {
  MatchInvitationModel,
  MatchInvitationPage,
} from "./invitations.models";
@UseGuards(GqlAuthGuard)
@Resolver()
export class MatchInvitationsResolver {
  constructor(private s: MatchInvitationsService) {}
  @Query(() => Int) myPendingMatchInvitationCount(@CurrentUser() u: AuthUser) {
    return this.s.count(u.id);
  }
  @Query(() => [MatchInvitationModel]) myMatchInvitationNotifications(
    @CurrentUser() u: AuthUser,
  ) {
    return this.s.notifications(u.id);
  }
  @Query(() => MatchInvitationPage) myMatchInvitations(
    @CurrentUser() u: AuthUser,
    @Args("status", {
      type: () => MatchParticipationStatus,
      defaultValue: MatchParticipationStatus.PENDING,
    })
    status: MatchParticipationStatus,
    @Args("cursor", { type: () => ID, nullable: true }) cursor?: string,
  ) {
    return this.s.list(u.id, status, cursor);
  }
  @Query(() => MatchInvitationPage) myPendingMatchInvitations(
    @CurrentUser() u: AuthUser,
    @Args("cursor", { type: () => ID, nullable: true }) cursor?: string,
  ) {
    return this.s.list(u.id, "PENDING", cursor);
  }
  @Query(() => MatchInvitationModel) matchInvitation(
    @CurrentUser() u: AuthUser,
    @Args("invitationId", { type: () => ID }) id: string,
  ) {
    return this.s.get(u.id, id);
  }
  @Query(() => [MatchInvitationModel]) matchInvitationsForMatch(
    @CurrentUser() u: AuthUser,
    @Args("matchId", { type: () => ID }) id: string,
  ) {
    return this.s.forMatch(u.id, id);
  }
  @Mutation(()=>[BulkDecisionResult]) bulkAcceptMatchInvitations(@CurrentUser() u:AuthUser,@Args("invitationIds",{type:()=>[ID]}) ids:string[]) {
    return this.s.bulkRespond(u.id,ids,true);
  }
  @Mutation(()=>[BulkDecisionResult]) bulkDeclineMatchInvitations(@CurrentUser() u:AuthUser,@Args("invitationIds",{type:()=>[ID]}) ids:string[]) {
    return this.s.bulkRespond(u.id,ids,false);
  }
  @Mutation(() => MatchInvitationModel) acceptMatchInvitation(
    @CurrentUser() u: AuthUser,
    @Args("invitationId", { type: () => ID }) id: string,
  ) {
    return this.s.respond(u.id, id, true);
  }
  @Mutation(() => MatchInvitationModel) declineMatchInvitation(
    @CurrentUser() u: AuthUser,
    @Args("invitationId", { type: () => ID }) id: string,
  ) {
    return this.s.respond(u.id, id, false);
  }
  @Mutation(() => MatchInvitationModel) cancelMatchInvitation(
    @CurrentUser() u: AuthUser,
    @Args("invitationId", { type: () => ID }) id: string,
  ) {
    return this.s.cancel(u.id, id);
  }
  @Mutation(() => MatchInvitationModel) markMatchInvitationRead(
    @CurrentUser() u: AuthUser,
    @Args("invitationId", { type: () => ID }) id: string,
  ) {
    return this.s.markRead(u.id, id);
  }
}
