import {assertReviewAvailable,reviewConflicts,isMatchClaimConflict,matchScope} from "./match-identity";
import {bulkPendingDecisions} from "../common/bulk-decisions";
import { GUEST_NOTICE_VERSION, GUEST_TERMS_VERSION, GUEST_NOTICE_TEXT, GuestAuthorization, guestPurpose } from "./guest-authorization";
import { FeedbackPrivacyPolicyService } from "../privacy/policy";
import { PRIVACY_NOTICE_VERSION } from "./privacy";
import { ClerkUserService } from "../auth/clerk/users";
import { privatePlayer, isClerkUserId } from "../auth/clerk/metadata";
import {
  isFeedbackRating,
  ensureDecimalFeedbackStorage,
} from "../common/feedback-rating";
import { FeedbackPrivacyService, privacyGrant, privacyEvents } from "./privacy";
import { isUUID } from "class-validator";
import { InternalRatingsService } from "../internal-ratings/internal-ratings.service";
import { ratingTransaction } from "../internal-ratings/transaction";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { dateRangeBounds } from "../common/date-range";
import { JwtService } from "@nestjs/jwt";
import { Prisma, FeedbackStatus, FeedbackReviewMode } from "@prisma/client";
import { randomBytes, randomUUID, createHash } from "crypto";
import { PrismaService } from "../prisma/prisma.service";
import {
  SubmitFeedbackInput,
  SubmitGuestFeedbackInput,
  UpdateFeedbackInput,
} from "../common/inputs";
import { SubmitFeedbackRequestInput } from "./request.models";
type Invite = {
  matchIds?: string[];
  reviewMode?: FeedbackReviewMode;
  kind: "guest-feedback";
  nonce: string;
  recipientId: string;
  sportId: string;
  matchId?: string;
  linkId?: string;
  assignedReviewerId?: string;
  guestSession?: boolean;
};
@Injectable()
export class FeedbackService {
  constructor(
    private db: PrismaService,
    private jwt: JwtService,
    private internal: InternalRatingsService = new InternalRatingsService(db),
    private privacy: FeedbackPrivacyService = new FeedbackPrivacyService(
      db,
      jwt,
    ),
    private users: ClerkUserService = new ClerkUserService(),
  ) {}
  async invite(
    actor: string,
    recipientId: string,
    sportId: string,
    matchId?: string,
    assignedReviewerId?: string,
    matchIds?: string[],
    reviewMode: FeedbackReviewMode = FeedbackReviewMode.INDIVIDUAL_MATCHES,
  ) {
    if (actor !== recipientId)
      throw new ForbiddenException(
        "Users may create invites for feedback about themselves",
      );
    if (!(await this.db.sport.findUnique({ where: { id: sportId } })))
      throw new NotFoundException("Sport not found");
    await this.validateMatch(recipientId, sportId, matchId);
    if (!Object.values(FeedbackReviewMode).includes(reviewMode))
      throw new BadRequestException("Invalid feedback mode");
    if (matchIds) {
      if (
        matchIds.length > 20 ||
        new Set(matchIds).size !== matchIds.length ||
        matchIds.some((id) => !isUUID(id))
      )
        throw new BadRequestException("Select at most 20 distinct matches");
      if (matchId && (matchIds.length !== 1 || matchIds[0] !== matchId))
        throw new BadRequestException("Conflicting match selection");
      await this.validateRequestMatches(
        this.db,
        recipientId,
        sportId,
        matchIds,
      );
      matchId = matchIds.length === 1 ? matchIds[0] : undefined;
    }
    if (assignedReviewerId) {
      if (
        !isClerkUserId(assignedReviewerId) ||
        assignedReviewerId === recipientId
      )
        throw new BadRequestException(
          "Choose a reviewer other than the recipient",
        );
      if (!(await this.users.getUserById(assignedReviewerId)))
        throw new NotFoundException("Reviewer not found");
    }
    const token = randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const link = await this.db.feedbackLink.create({
      data: {
        recipientId,
        sportId,
        matchId,
        assignedReviewerId,
        mode: reviewMode,
        ...(matchIds?.length
          ? {
              requestMatches: {
                create: matchIds.map((id, displayOrder) => ({
                  matchId: id,
                  displayOrder,
                })),
              },
            }
          : {}),
        tokenHash: this.tokenHash(token),
        expiresAt,
      },
    });
    return { token, expiresAt, linkId: link.id };
  }
  private tokenHash(token: string) {
    return createHash("sha256").update(token).digest("hex");
  }
  async revokeLink(actor: string, id: string) {
    return ratingTransaction(this.db, async (tx) => {
      const link = await tx.feedbackLink.findUnique({ where: { id } });
      if (!link) throw new NotFoundException("Feedback link not found");
      if (link.recipientId !== actor) throw new ForbiddenException();
      await tx.feedbackLink.update({
        where: { id },
        data: { revokedAt: link.revokedAt ?? new Date() },
      });
      return true;
    });
  }
  async reviewerSuggestions(
    actor: string | undefined,
    search: string,
    token?: string,
    recipientId?: string,
  ) {
    const invitation = token ? await this.verifyInvitation(token) : null;
    if (!invitation && !actor)
      throw new UnauthorizedException("Sign in or open a feedback invitation");
    if (invitation?.guestSession) return [];
    const recipient = invitation?.recipientId ?? recipientId;
    if (!recipient || !isClerkUserId(recipient))
      throw new BadRequestException("A valid recipient is required");
    if (invitation && recipientId && recipientId !== invitation.recipientId)
      throw new UnauthorizedException("Invitation does not match recipient");
    const query = search.trim();
    if (query.length > 40)
      throw new BadRequestException("Search must be at most 40 characters");
    if (query.length < 2) return [];
    const found = await this.users.search(query, 10);
    return found
      .filter(
        (p) =>
          p.id !== recipient &&
          (!invitation?.assignedReviewerId ||
            p.id === invitation.assignedReviewerId),
      )
      .map((p) => ({ id: p.id, username: p.username }));
  }
  async guestSharingAvailable(actor:string, id:string) {
    if(!isUUID(id)) return false;
    const f=await this.db.feedback.findUnique({where:{id},include:{analysisJob:true,associatedMatches:true}});
    return !!f && f.recipientId===actor && !f.reviewerId && f.status==="PUBLISHED" && !f.rejectedAt
      && !f.recipientSharingAuthorizedAt && guestPurpose(f.guestSubmissionAuthorization,"MATCH_COMMENTS")
      && (!!f.matchId || f.associatedMatches.length>0) && ["ALLOW","UNASSESSED"].includes(f.analysisJob?.moderation??"UNASSESSED")
      && await new FeedbackPrivacyPolicyService(this.db,this.users).allows(actor,"showApprovedFeedback");
  }
  async approveGuestSharing(actor:string,id:string) {
    if(!await this.guestSharingAvailable(actor,id)) throw new ForbiddenException("Guest comment sharing is unavailable. Review your Feedback & Privacy settings and this feedback’s authorization.");
    return this.db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM "Feedback" WHERE id=${id}::uuid FOR UPDATE`;
      const f=await tx.feedback.findUniqueOrThrow({where:{id},include:{analysisJob:true}});
      if(f.recipientId!==actor || f.reviewerId || f.status!=="PUBLISHED" || f.rejectedAt || !guestPurpose(f.guestSubmissionAuthorization,"MATCH_COMMENTS") || !["ALLOW","UNASSESSED"].includes(f.analysisJob?.moderation??"UNASSESSED")) throw new ForbiddenException("Guest comment sharing is unavailable");
      await tx.feedbackPrivacyEvent.create({data:{feedbackId:id,purpose:"GUEST_COMMENT_DISPLAY_APPROVAL",allowed:true,noticeVersion:GUEST_NOTICE_VERSION,actorId:actor,actorRole:"RECIPIENT"}});
      return tx.feedback.update({where:{id},data:{recipientSharingAuthorizedAt:new Date()}});
    });
  }
  conflicts(actor:string,recipientId:string,ids:string[]){return reviewConflicts(this.db,actor,recipientId,ids);}
  async submit(reviewerId: string, input: SubmitFeedbackInput) {
    return this.create(input, input.asGuest ? {submittedById:reviewerId,guestName:input.guestName?.trim()||"Guest reviewer"} : { reviewerId });
  }
  private async verifyInvitation(
    token: string,
    tx: Prisma.TransactionClient | PrismaService = this.db,
  ): Promise<
    Invite & {
      exp: number;
    }
  > {
    try {
      if (typeof token !== "string" || token.length > 8192) throw new Error();
      if (/^[a-f0-9]{64}$/.test(token)) {
        const link = await tx.feedbackLink.findUnique({
          where: { tokenHash: this.tokenHash(token) },
          include: { requestMatches: { orderBy: { displayOrder: "asc" } } },
        });
        if (!link || link.revokedAt || link.expiresAt.getTime() <= Date.now())
          throw new Error();
        return {
          kind: "guest-feedback",
          matchIds: link.requestMatches?.map((row) => row.matchId) ?? [],
          reviewMode: link.mode,
          nonce: link.id,
          linkId: link.id,
          recipientId: link.recipientId,
          sportId: link.sportId,
          matchId: link.matchId ?? undefined,
          assignedReviewerId: link.assignedReviewerId ?? undefined,
          exp: Math.floor(link.expiresAt.getTime() / 1000),
        };
      }
      const claims = await this.jwt.verifyAsync<{
        kind: string;
        linkId?: string;
        sourceSubmissionId?: string;
        exp: number;
      }>(token);
      if (claims.kind === "guest-feedback-followup") {
        if (
          !isUUID(claims.linkId) ||
          !isUUID(claims.sourceSubmissionId) ||
          !Number.isInteger(claims.exp)
        )
          throw new Error();
        const link = await tx.feedbackLink.findUnique({
          where: { id: claims.linkId },
          include: { requestMatches: { orderBy: { displayOrder: "asc" } } },
        });
        const source = await tx.feedbackSubmission.findFirst({
          where: {
            id: claims.sourceSubmissionId,
            feedbackLinkId: claims.linkId,
            feedback: { some: {} },
          },
          select: { id: true },
        });
        if (
          !link ||
          !source ||
          link.revokedAt ||
          !link.requestMatches.length ||
          link.expiresAt.getTime() <= Date.now() ||
          claims.exp * 1000 > link.expiresAt.getTime() ||
          claims.exp * 1000 <= Date.now()
        )
          throw new Error();
        return {
          kind: "guest-feedback",
          guestSession: true,
          nonce: source.id,
          linkId: link.id,
          recipientId: link.recipientId,
          sportId: link.sportId,
          matchId: link.matchId ?? undefined,
          matchIds: link.requestMatches.map((row) => row.matchId),
          reviewMode: link.mode,
          exp: claims.exp,
        };
      }
      throw new Error("Retired invitation format");
    } catch {
      throw new UnauthorizedException("Invalid or expired guest invitation");
    }
  }
  async guestAuthorization(input:{guestNoticeToken?:string;guestSubmissionAction?:string}, actor:string|undefined, token?:string):Promise<GuestAuthorization> {
    const now=new Date().toISOString();
    let claims:any=null;
    if(input.guestNoticeToken) {
      try { claims=await this.jwt.verifyAsync(input.guestNoticeToken); } catch { /* Routine private submission is still available. */ }
    }
    const valid=!!claims && !!token && claims.kind==="guest-submission-notice" && claims.scope===this.tokenHash(token)
      && claims.actorId===(actor??null) && claims.noticeVersion===GUEST_NOTICE_VERSION && claims.termsVersion===GUEST_TERMS_VERSION
      && typeof claims.servedAt==="string" && claims.servedAt<=now;
    const explicit=input.guestSubmissionAction==="SUBMIT_WITH_AI_COACHING";
    if(input.guestSubmissionAction && !["SUBMIT_FEEDBACK","SUBMIT_WITH_AI_COACHING"].includes(input.guestSubmissionAction))
      throw new BadRequestException("Unknown guest submission action");
    if(explicit && (!valid || !!actor)) throw new BadRequestException("Optional guest AI requires the guest to open a fresh invitation while signed out and choose Submit with AI coaching (18+). Ordinary submission is still available.");
    const direct=valid&&!actor;
    return {version:1,method:actor?"DELEGATED_GUEST":direct?"DIRECT_GUEST_FORM":"UNVERIFIED_LEGACY_FORM",
      noticeId:valid?claims.noticeId:null,noticeVersion:valid?GUEST_NOTICE_VERSION:null,termsVersion:valid?GUEST_TERMS_VERSION:null,
      noticeServedAt:valid?claims.servedAt:null,acknowledgedAt:direct?now:null,aiAuthorizedAt:explicit?now:null,adultAttested:explicit,
      purposes:direct?["STORAGE","PRIVATE_ANALYTICS","MATCH_COMMENTS",...(explicit?["EXTERNAL_AI_COACHING" as const]:[])]:["STORAGE"]};
  }
  async invitation(token: string, actor?:string) {
    const payload = await this.verifyInvitation(token);
    const recipient = await this.users.getUserById(payload.recipientId);
    if (!recipient) throw new NotFoundException("Player not found");
    const sport = await this.db.sport.findUnique({
      where: { id: payload.sportId },
      include: {
        skills: { where: { active: true }, orderBy: { name: "asc" } },
      },
    });
    if (!sport) throw new NotFoundException("Sport not found");
    let match = null;
    if (payload.matchId) {
      await this.validateMatch(
        payload.recipientId,
        payload.sportId,
        payload.matchId,
      );
      const source = await this.db.match.findUniqueOrThrow({
        where: { id: payload.matchId },
        select: {
          id: true,
          playedAt: true,
          teams: {
            orderBy: { teamNumber: "asc" },
            select: {
              teamNumber: true,
              score: true,
              participants: {
                where: { status: "ACCEPTED" },
                select: {
                  guestName: true,
                  userId: true,
                },
              },
            },
          },
          participants: {
            where: { teamId: null, status: "ACCEPTED" },
            select: { guestName: true, userId: true },
          },
        },
      });
      const names = await this.users.getUsersByIds(
        [
          ...source.teams.flatMap((t) => t.participants),
          ...source.participants,
        ].flatMap((p) => (p.userId ? [p.userId] : [])),
      );
      const name = (player: {
        guestName: string | null;
        userId: string | null;
      }) =>
        player.userId
          ? (names.get(player.userId)?.username ?? "Deleted player")
          : (player.guestName ?? "Guest");
      match = {
        id: source.id,
        playedAt: source.playedAt,
        teams: source.teams.map((team) => ({
          teamNumber: team.teamNumber,
          score: team.score,
          players: team.participants.map(name),
        })),
        unassignedPlayers: source.participants.map(name),
      };
    }
    const requestMatches = payload.matchIds?.length
      ? await this.requestMatchPreviews(
          payload.recipientId,
          payload.sportId,
          payload.matchIds,
        )
      : [];
    return {
      guestSubmissionNotice: payload.assignedReviewerId?null:{version:GUEST_NOTICE_VERSION,termsVersion:GUEST_TERMS_VERSION,text:GUEST_NOTICE_TEXT,
        context:actor?"DELEGATED":"DIRECT_GUEST",aiActionAvailable:!actor,
        authorizationToken:await this.jwt.signAsync({kind:"guest-submission-notice",noticeId:randomUUID(),noticeVersion:GUEST_NOTICE_VERSION,termsVersion:GUEST_TERMS_VERSION,servedAt:new Date().toISOString(),scope:this.tokenHash(token),actorId:actor??null},{expiresIn:Math.max(1,Math.min(1800,payload.exp-Math.floor(Date.now()/1000)))})},
      guestSession: !!payload.guestSession,
      reviewMode: payload.reviewMode ?? FeedbackReviewMode.INDIVIDUAL_MATCHES,
      matches: requestMatches,
      recipientId: payload.recipientId,
      recipientUsername: recipient.username ?? "Player",
      assignedReviewer: payload.assignedReviewerId
        ? ((p) => ({ id: p.id, username: p.username }))(
            await this.users.getPublicPlayerProfile(payload.assignedReviewerId),
          )
        : null,
      approvalRequired: !!payload.assignedReviewerId,
      sport,
      match,
    };
  }
  async submitGuest(input: SubmitGuestFeedbackInput, submittedById?: string) {
    const payload = await this.verifyInvitation(input.token);
    if (
      payload.recipientId !== input.recipientId ||
      payload.sportId !== input.sportId ||
      (payload.matchId ?? null) !== (input.matchId ?? null)
    )
      throw new UnauthorizedException("Invitation does not match submission");
    if(payload.guestSession && (input.asGuest===false || input.assignedReviewerId))
      throw new ForbiddenException("This session is for an unverified guest review only");
    if(input.asGuest===false && !submittedById && !payload.assignedReviewerId && !input.assignedReviewerId)
      throw new UnauthorizedException("Sign in to submit as a registered reviewer");
    return this.privacy.guestReceipt(
      await this.create(input, {
        reviewerId:input.asGuest===false?submittedById:undefined,
        linkToken: input.token,
        submittedById,
        guestName: input.guestName?.trim() || "Guest reviewer",
        nonce: payload.nonce,
        expiresAt: new Date(payload.exp * 1000),
      }),
    );
  }
  private async create(
    input: SubmitFeedbackInput,
    identity: {
      reviewerId?: string;
      guestName?: string;
      nonce?: string;
      expiresAt?: Date;
      linkToken?: string;
      submittedById?: string;
      batch?: boolean;
      selectedMatchIds?: string[];
      submissionId?: string;
    },
    transaction?: Prisma.TransactionClient,
  ) {
    if (identity.reviewerId === input.recipientId && !input.assignedReviewerId)
      throw new BadRequestException("Self-feedback is not allowed");
    if (input.ratings.some((r) => !isFeedbackRating(r.rating)))
      throw new BadRequestException(
        "Ratings must be from 1.0 to 5.0 in increments of 0.1",
      );
    const skillIds = input.ratings.map((r) => r.skillId);
    if (new Set(skillIds).size !== skillIds.length)
      throw new BadRequestException("Duplicate skill rating");
    const work = async (tx: Prisma.TransactionClient) => {
      await ensureDecimalFeedbackStorage(tx, input.ratings);
      const invitation = identity.linkToken
        ? await this.verifyInvitation(identity.linkToken, tx)
        : null;
      if (
        invitation &&
        (invitation.recipientId !== input.recipientId ||
          invitation.sportId !== input.sportId ||
          (identity.batch
            ? invitation.reviewMode === FeedbackReviewMode.INDIVIDUAL_MATCHES
              ? !invitation.matchIds?.includes(input.matchId ?? "")
              : !!input.matchId
            : (invitation.matchId ?? null) !== (input.matchId ?? null)))
      )
        throw new UnauthorizedException("Invitation does not match submission");
      if (invitation?.matchIds?.length && !identity.batch)
        throw new BadRequestException("Submit all request reviews together");
      if (
        invitation?.assignedReviewerId &&
        input.assignedReviewerId &&
        input.assignedReviewerId !== invitation.assignedReviewerId
      )
        throw new BadRequestException(
          "This link already has a designated reviewer",
        );
      const assignedReviewerId =
        invitation?.assignedReviewerId ?? input.assignedReviewerId;
      const approvalRequired = !!assignedReviewerId;
      const scopedMatches=identity.batch ? invitation?.reviewMode===FeedbackReviewMode.COMBINED_MATCHES ? (identity.selectedMatchIds??invitation.matchIds??[]) : input.matchId?[input.matchId]:[] : input.matchId?[input.matchId]:[];
      const reviewerKey=assignedReviewerId||identity.reviewerId ? `registered:${assignedReviewerId??identity.reviewerId}` : invitation?.guestSession ? `guest-session:${invitation.nonce}` : undefined;
      await assertReviewAvailable(tx,reviewerKey,input.recipientId,scopedMatches,identity.submittedById??identity.reviewerId);

      if (
        assignedReviewerId &&
        (!isClerkUserId(assignedReviewerId) ||
          !(await this.users.getUserById(assignedReviewerId)))
      )
        throw new NotFoundException("Reviewer not found");
      if (assignedReviewerId === input.recipientId)
        throw new BadRequestException("Self-feedback is not allowed");
      let feedbackLinkId = invitation?.linkId;
      if (approvalRequired && invitation && !feedbackLinkId) {
        const legacyLink = await tx.feedbackLink.upsert({
          where: { tokenHash: this.tokenHash(identity.linkToken!) },
          update: {},
          create: {
            tokenHash: this.tokenHash(identity.linkToken!),
            recipientId: invitation.recipientId,
            sportId: invitation.sportId,
            matchId: invitation.matchId,
            expiresAt: new Date(invitation.exp * 1000),
          },
        });
        if (legacyLink.revokedAt)
          throw new UnauthorizedException(
            "Invalid or expired guest invitation",
          );
        feedbackLinkId = legacyLink.id;
      }
      const [recipient, sport, skills] = await Promise.all([
        this.users.getUserById(input.recipientId),
        tx.sport.findUnique({
          where: { id: input.sportId },
          select: { id: true },
        }),
        tx.skill.findMany({
          where: { id: { in: skillIds }, sportId: input.sportId, active: true },
          select: { id: true },
        }),
      ]);
      if (!recipient) throw new NotFoundException("Recipient not found");
      if (!sport) throw new NotFoundException("Sport not found");
      if (skills.length !== skillIds.length)
        throw new BadRequestException(
          "A rating skill is invalid or belongs to another sport",
        );
      await this.validateMatchTx(
        tx,
        input.recipientId,
        input.sportId,
        input.matchId,
      );
      const capturedAt = new Date();
      let assessment: null | {
        id: string;
        overallLevel: string;
        updatedAt: Date;
        ratings: {
          skillId: string;
          rating: number;
          updatedAt: Date;
        }[];
      } = null;
      if (identity.reviewerId && !approvalRequired) {
        const a = privatePlayer(
          await this.users.getUserById(identity.reviewerId, true),
        ).assessment;
        if (a && a.sportId === input.sportId) {
          const updatedAt = new Date(a.updatedAt);
          assessment = {
            id: a.id,
            overallLevel: a.overallLevel,
            updatedAt,
            ratings: a.ratings.map((r) => ({ ...r, updatedAt })),
          };
        }
      }
      const feedback = await tx.feedback.create({
        data: {
          submittedAt: new Date(),
          submissionId: identity.submissionId,
          recipientId: input.recipientId,
          sportId: input.sportId,
          matchId: input.matchId,
          overallComment: input.overallComment,
          ...privacyGrant(identity.reviewerId && !approvalRequired ? {
            privateAnalyticsAllowed:true,
            privateCoachingAllowed:await new FeedbackPrivacyPolicyService(this.db,this.users).allows(identity.reviewerId,"allowAiAnalysisOfWrittenFeedback"),
            privacyNoticeVersion:PRIVACY_NOTICE_VERSION,
          } : {}, !approvalRequired),
          ...(!identity.reviewerId && !approvalRequired ? {guestSubmissionAuthorization:{...await this.guestAuthorization(input,identity.submittedById,identity.linkToken),...(invitation?.guestSession?{reviewSessionId:invitation.nonce}:{})}} : {}),
          // Existing authored-public grants are preserved; the account settings have no authored-public permission.
          authorCommentSharingAllowed:false,
          analyticsAllowed: input.analyticsAllowed ?? false,
          evidenceAllowed: input.evidenceAllowed ?? false,
          reviewerId: assignedReviewerId ?? identity.reviewerId,
          guestName: assignedReviewerId || identity.reviewerId ? undefined : identity.guestName,
          guestInviteNonce: identity.nonce,
          guestInviteExpiresAt: identity.expiresAt,
          feedbackLinkId,
          submittedById: identity.submittedById ?? identity.reviewerId,
          approvalRequired,
          ...(!approvalRequired && identity.reviewerId
            ? { approvedAt: new Date(), approvedById: identity.reviewerId }
            : {}),
          status: approvalRequired ? "PENDING" : "PUBLISHED",
          ...(assessment
            ? {
                reviewerOverallLevelAtSubmission: assessment.overallLevel,
                reviewerSnapshotCapturedAt: capturedAt,
                reviewerSelfAssessmentUpdatedAtAtSubmission:
                  assessment.updatedAt,
                reviewerSelfAssessmentIdAtSubmission: assessment.id,
              }
            : {}),
        },
      });
      await privacyEvents(
        tx,
        feedback,
        !approvalRequired ? (identity.reviewerId ?? null) : null,
        approvalRequired
          ? "UNAUTHORIZED_DRAFT"
          : identity.reviewerId
            ? "REGISTERED_REVIEWER"
            : "GUEST",
      );
      await tx.feedbackRating.createMany({
        data: await Promise.all(
          input.ratings.map(async (r) => ({
            feedbackId: feedback.id,
            skillId: r.skillId,
            rating: r.rating,
            comment: r.comment,
            ...(await this.internal.snapshotReviewerInfluence(
              tx,
              assignedReviewerId ?? identity.reviewerId ?? null,
              r.skillId,
            )),
          })),
        ),
      });
      if (assessment?.ratings.length)
        await tx.feedbackReviewerSkillSnapshot.createMany({
          data: assessment.ratings.map((r) => ({
            feedbackId: feedback.id,
            skillId: r.skillId,
            ratingAtSubmission: r.rating,
            sourceRatingUpdatedAt: r.updatedAt,
            capturedAt,
          })),
        });
      if (!approvalRequired && !identity.batch)
        await this.internal.syncFeedback(tx, feedback.id);
      return tx.feedback.findUniqueOrThrow({
        where: { id: feedback.id },
        include: {
          ratings: true,
          reviewerSkillSnapshots: true,
          associatedMatches: {
            include: {
              match: {
                select: { id: true, description: true, playedAt: true },
              },
            },
          },
        },
      });
    };
    if(transaction)return work(transaction);
    try{return await ratingTransaction(this.db, work);}catch(error){
      if(isMatchClaimConflict(error))await assertReviewAvailable(this.db,input.assignedReviewerId||identity.reviewerId?`registered:${input.assignedReviewerId??identity.reviewerId}`:undefined,input.recipientId,input.matchId?[input.matchId]:[],identity.submittedById??identity.reviewerId);
      throw error;
    }
  }
  private async validateRequestMatches(
    tx: Prisma.TransactionClient | PrismaService,
    recipientId: string,
    sportId: string,
    ids: string[],
  ) {
    if (!ids.length) return;
    const rows = await tx.match.findMany({
      where: {
        id: { in: ids },
        sportId,
        participants: { some: { userId: recipientId, status: "ACCEPTED" } },
      },
      select: { id: true },
    });
    if (rows.length !== ids.length)
      throw new BadRequestException(
        "Every selected match must belong to this sport and include the recipient",
      );
  }
  private async requestMatchPreviews(
    recipientId: string,
    sportId: string,
    ids: string[],
  ) {
    const rows = await this.db.match.findMany({
      where: {
        id: { in: ids },
        sportId,
        participants: { some: { userId: recipientId, status: "ACCEPTED" } },
      },
      include: {
        teams: {
          orderBy: { teamNumber: "asc" },
          include: {
            participants: { where: { status: "ACCEPTED" }, include: {} },
          },
        },
        participants: {
          where: { teamId: null, status: "ACCEPTED" },
          include: {},
        },
      },
    });
    if (rows.length !== ids.length)
      throw new BadRequestException(
        "A requested match is no longer available to this recipient",
      );
    const names = await this.users.getUsersByIds(
      rows
        .flatMap((m) => [
          ...m.teams.flatMap((t) => t.participants),
          ...m.participants,
        ])
        .flatMap((p) => (p.userId ? [p.userId] : [])),
    );
    const name = (p: { guestName: string | null; userId: string | null }) =>
      p.userId
        ? (names.get(p.userId)?.username ?? "Deleted player")
        : (p.guestName ?? "Guest");
    return ids.map((id) => {
      const row = rows.find((r) => r.id === id)!;
      return {
        id: row.id,
        playedAt: row.playedAt,
        teams: row.teams.map((t) => ({
          teamNumber: t.teamNumber,
          score: t.score,
          players: t.participants.map(name),
        })),
        unassignedPlayers: row.participants.map(name),
      };
    });
  }
  async startGuestReviewSession(token: string, completedSubmissionId: string) {
    const invitation = await this.verifyInvitation(token);
    if (
      !invitation.linkId ||
      !invitation.matchIds?.length ||
      !isUUID(completedSubmissionId)
    )
      throw new UnauthorizedException("A completed match review is required");
    const source = await this.db.feedbackSubmission.findUnique({
      where: {
        feedbackLinkId_clientSubmissionId: {
          feedbackLinkId: invitation.linkId,
          clientSubmissionId: completedSubmissionId,
        },
      },
      select: {
        id: true,
        createdAt: true,
        feedback: { select: { id: true } },
      },
    });
    if (!source?.feedback.length)
      throw new UnauthorizedException("A completed match review is required");
    // A completed receipt only authorizes a handoff from its own review session.
    // Root reviews use the link nonce; follow-ups use their parent receipt ID.
    const scoped = await this.db.feedback.count({
      where: { submissionId: source.id, guestInviteNonce: invitation.nonce },
    });
    if (scoped !== source.feedback.length)
      throw new UnauthorizedException(
        "This receipt belongs to another review session",
      );
    const issuedAt = Math.floor(source.createdAt.getTime() / 1000);
    const followup = await this.jwt.signAsync(
      {
        kind: "guest-feedback-followup",
        linkId: invitation.linkId,
        sourceSubmissionId: source.id,
        iat: issuedAt,
      },
      // Override the login-token TTL while preserving a deterministic handoff.
      { expiresIn: invitation.exp - issuedAt, noTimestamp: false },
    );
    return { token: followup, expiresAt: new Date(invitation.exp * 1000) };
  }
  async submitRequest(
    input: SubmitFeedbackRequestInput,
    submittedById?: string,
  ) {
    let reservation: {key?:string; recipient:string; ids:string[]} | undefined;
    let rows;
    try { rows = await ratingTransaction(this.db, async (tx) => {
      const invitation = await this.verifyInvitation(input.token, tx);
      const authorizedIds=invitation.matchIds??[];
      const ids=input.selectedMatchIds??authorizedIds;
      if(!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!authorizedIds.includes(id)))throw new BadRequestException("Select a nonempty subset of the invited matches");
      if (!invitation.linkId || !ids.length)
        throw new BadRequestException(
          "Use the original submission flow for this invitation",
        );
      if (
        !isUUID(input.submissionId) ||
        !Array.isArray(input.reviews) ||
        input.reviews.length > 20
      )
        throw new BadRequestException("Invalid request submission");
      const individual =
        invitation.reviewMode === FeedbackReviewMode.INDIVIDUAL_MATCHES;
      if (
        individual
          ? input.reviews.length !== ids.length ||
            new Set(input.reviews.map((r) => r.matchId)).size !== ids.length ||
            input.reviews.some((r) => !ids.includes(r.matchId ?? ""))
          : input.reviews.length !== 1 || !!input.reviews[0].matchId
      )
        throw new BadRequestException(
          "Reviews must exactly match the authorized request",
        );
      for (const review of input.reviews) {
        if (
          !review.ratings?.length ||
          review.ratings.length > 20 ||
          review.ratings.some(
            (r) =>
              !isUUID(r.skillId) ||
              !isFeedbackRating(r.rating) ||
              (r.comment?.length ?? 0) > 5000,
          ) ||
          (review.overallComment?.length ?? 0) > 5000
        )
          throw new BadRequestException("Invalid skill ratings or comments");
      }
      if (
        invitation.guestSession &&
        (input.asGuest !== true || input.assignedReviewerId)
      )
        throw new ForbiddenException(
          "This session is for an unverified guest review only",
        );
      const assigned =
        invitation.assignedReviewerId ?? input.assignedReviewerId;
      if (input.asGuest === false && !submittedById && !assigned)
        throw new UnauthorizedException(
          "Sign in to submit as a registered reviewer",
        );
      const reviewerId =
        !assigned && input.asGuest === false ? submittedById : undefined;
      const canonical = {
        ...input,
        reviews: [...input.reviews].sort((a, b) =>
          (a.matchId ?? "").localeCompare(b.matchId ?? ""),
        ),
        submittedById,
      };
      const payloadHash = createHash("sha256")
        .update(JSON.stringify(canonical))
        .digest("hex");
      const previous = await tx.feedbackSubmission.findUnique({
        where: {
          feedbackLinkId_clientSubmissionId: {
            feedbackLinkId: invitation.linkId,
            clientSubmissionId: input.submissionId,
          },
        },
        include: {
          feedback: {
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            include: {
              ratings: true,
              associatedMatches: { include: { match: true } },
            },
          },
        },
      });
      if (previous) {
        if (previous.payloadHash !== payloadHash)
          throw new BadRequestException(
            "Submission ID was already used for different feedback",
          );
        return previous.feedback;
      }
      reservation={key:assigned||reviewerId?`registered:${assigned??reviewerId}`:invitation.guestSession?`guest-session:${invitation.nonce}`:undefined,recipient:invitation.recipientId,ids};
      await assertReviewAvailable(tx,assigned||reviewerId?`registered:${assigned??reviewerId}`:invitation.guestSession?`guest-session:${invitation.nonce}`:undefined,invitation.recipientId,ids,submittedById);
      await this.validateRequestMatches(
        tx,
        invitation.recipientId,
        invitation.sportId,
        ids,
      );
      const batch = await tx.feedbackSubmission.create({
        data: {
          feedbackLinkId: invitation.linkId,
          clientSubmissionId: input.submissionId,
          payloadHash,
        },
      });
      const created = [];
      for (const id of individual ? ids : [null]) {
        const review = individual
          ? input.reviews.find((r) => r.matchId === id)!
          : input.reviews[0];
        const record = await this.create(
          {
            ...review,
            guestNoticeToken:input.guestNoticeToken,
            guestSubmissionAction:input.guestSubmissionAction,
            matchId: id ?? undefined,
            recipientId: invitation.recipientId,
            sportId: invitation.sportId,
            assignedReviewerId: input.assignedReviewerId,
          },
          {
            linkToken: input.token,
            submittedById,
            reviewerId,
            guestName: reviewerId
              ? undefined
              : input.guestName?.trim() || "Guest reviewer",
            nonce: invitation.nonce,
            expiresAt: new Date(invitation.exp * 1000),
            batch: true,
            selectedMatchIds:ids,
            submissionId: batch.id,
          },
          tx,
        );
        if (!individual)
          await tx.feedbackMatch.createMany({
            data: ids.map((matchId) => ({ feedbackId: record.id, matchId })),
          });
        created.push(record);
      }
      for (const record of created)
        if (record.status === "PUBLISHED")
          await this.internal.syncFeedback(tx, record.id);
      await tx.feedbackLink.update({
        where: { id: invitation.linkId },
        data: { lastSubmittedAt: new Date() },
      });
      return tx.feedback.findMany({
        where: { submissionId: batch.id },
        include: {
          ratings: true,
          associatedMatches: { include: { match: true } },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
    }); } catch(error) {
      // A direct database writer can race the preflight; translate only after the failed transaction rolls back.
      if(isMatchClaimConflict(error)&&reservation)await assertReviewAvailable(this.db,reservation.key,reservation.recipient,reservation.ids,submittedById);
      throw error;
    }
    return Promise.all(rows.map((row) => this.privacy.guestReceipt(row)));
  }
  private async validateMatch(
    recipientId: string,
    sportId: string,
    matchId?: string,
  ) {
    return this.validateMatchTx(this.db, recipientId, sportId, matchId);
  }
  private async validateMatchTx(
    tx: Prisma.TransactionClient | PrismaService,
    recipientId: string,
    sportId: string,
    matchId?: string,
  ) {
    if (!matchId) return;
    const match = await tx.match.findUnique({
      where: { id: matchId },
      include: {
        participants: {
          where: { userId: recipientId, status: "ACCEPTED" },
          select: { id: true },
        },
      },
    });
    if (!match) throw new NotFoundException("Match not found");
    if (match.sportId && match.sportId !== sportId)
      throw new BadRequestException("Match sport differs from feedback sport");
    if (!match.participants.length)
      throw new BadRequestException("Recipient is not a match participant");
  }
  pendingApprovalCount(actor: string) {
    return this.db.feedback.count({
      where: { reviewerId: actor, approvalRequired: true, status: "PENDING" },
    });
  }
  recentPendingApprovals(actor: string) {
    return this.db.feedback
      .findMany({
        where: { reviewerId: actor, approvalRequired: true, status: "PENDING" },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 3,
        select: {
          id: true,
          status: true,
          createdAt: true,
          recipientId: true,
          match: { select: { id: true, playedAt: true, description: true } },
          associatedMatches: {
            orderBy: [{ match: { playedAt: "desc" } }, { matchId: "desc" }],
            take: 1,
            select: {
              match: {
                select: { id: true, playedAt: true, description: true },
              },
            },
          },
          _count: { select: { ratings: true, associatedMatches: true } },
        },
      })
      .then((rows) =>
        rows.map((row) => ({
          id: row.id,
          status: row.status,
          createdAt: row.createdAt,
          recipientUsername: "Player",
          recipientId: row.recipientId,
          ratedSkillCount: row._count.ratings,
          matchCount: row.match ? 1 : row._count.associatedMatches,
          match: row.match ?? row.associatedMatches[0]?.match ?? null,
        })),
      );
  }
  async approvals(
    actor: string,
    status: FeedbackStatus = FeedbackStatus.PENDING,
    cursor?: string,
  ) {
    if (
      ![
        FeedbackStatus.PENDING,
        FeedbackStatus.PUBLISHED,
        FeedbackStatus.REJECTED,
      ].some((value) => value === status)
    )
      throw new BadRequestException(
        "Choose Pending, Approved or Rejected approvals",
      );
    if (cursor && !isUUID(cursor))
      throw new BadRequestException("Invalid approval cursor");
    const where: Prisma.FeedbackWhereInput = {
      reviewerId: actor,
      approvalRequired: true,
      status,
      ...(status === FeedbackStatus.PUBLISHED
        ? { approvedById: actor, approvedAt: { not: null } }
        : {}),
      ...(status === FeedbackStatus.REJECTED
        ? { rejectedById: actor, rejectedAt: { not: null } }
        : {}),
    };
    return this.db.$transaction(
      async (tx) => {
        const anchor = cursor
          ? await tx.feedback.findFirst({
              where: { ...where, id: cursor },
              select: { id: true, createdAt: true },
            })
          : null;
        if (cursor && !anchor)
          throw new BadRequestException(
            "This approval page changed. Refresh the list",
          );
        const [totalCount, rows] = await Promise.all([
          tx.feedback.count({ where }),
          tx.feedback.findMany({
            where: {
              ...where,
              ...(anchor
                ? {
                    OR: [
                      { createdAt: { lt: anchor.createdAt } },
                      { createdAt: anchor.createdAt, id: { lt: anchor.id } },
                    ],
                  }
                : {}),
            },
            take: 11,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            include: {
              match: {
                select: { id: true, playedAt: true, description: true },
              },
              associatedMatches: {
                orderBy: { matchId: "asc" },
                include: {
                  match: {
                    select: { id: true, playedAt: true, description: true },
                  },
                },
              },
              ratings: {
                orderBy: { skillId: "asc" },
                include: { skill: { select: { name: true } } },
              },
            },
          }),
        ]);
        const items = rows.slice(0, 10).map((row) => ({
          ...row,
          recipientUsername: "Player",
          recipientId: row.recipientId,
          matches: row.match
            ? [row.match]
            : row.associatedMatches.map((r) => r.match),
          ratings: row.ratings.map((r) => ({
            ...r,
            skillName: r.skill.name,
          })),
        }));
        return {
          totalCount,
          items,
          nextCursor: rows.length > 10 ? items[items.length - 1].id : null,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  async pendingApprovals(actor: string, cursor?: string) {
    const where: Prisma.FeedbackWhereInput = {
      reviewerId: actor,
      approvalRequired: true,
      status: "PENDING",
    };
    const [totalCount, rows] = await this.db.$transaction(
      async (tx) =>
        Promise.all([
          tx.feedback.count({ where }),
          tx.feedback.findMany({
            where,
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            take: 11,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
            include: {
              match: {
                select: { id: true, playedAt: true, description: true },
              },
              associatedMatches: {
                include: {
                  match: {
                    select: { id: true, description: true, playedAt: true },
                  },
                },
              },
              ratings: { include: { skill: { select: { name: true } } } },
            },
          }),
        ]),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    const hasMore = rows.length > 10;
    const items = rows.slice(0, 10).map((row) => ({
      ...row,
      recipientUsername: "Player",
      recipientId: row.recipientId,
      matches: row.match
        ? [row.match]
        : row.associatedMatches.map((r) => r.match),
      ratings: row.ratings.map((r) => ({ ...r, skillName: r.skill.name })),
    }));
    return {
      totalCount,
      items,
      nextCursor: hasMore ? items[items.length - 1].id : null,
    };
  }
  bulkDecide(actor:string,ids:string[],approve:boolean) {
    return bulkPendingDecisions(ids,approve?"PUBLISHED":"REJECTED",async id=>{
      const row=await this.db.feedback.findUnique({where:{id},select:{reviewerId:true,approvalRequired:true,status:true}});
      return row?{owned:row.reviewerId===actor && row.approvalRequired,status:row.status}:null;
    },id=>this.decide(actor,id,approve));
  }
  async decide(actor: string, id: string, approve: boolean, reason?: string) {
    const policy = new FeedbackPrivacyPolicyService(this.db, this.users);
    const authorAi =
      approve &&
      (await policy.allows(actor, "allowAiAnalysisOfWrittenFeedback"));
    if (reason && reason.length > 1000)
      throw new BadRequestException("Rejection reason is too long");
    return ratingTransaction(this.db, async (tx) => {
      const feedback = await tx.feedback.findUnique({
        where: { id },
        include: {
          feedbackLink: { include: { requestMatches: true } },
          ratings: true,
          reviewerSkillSnapshots: true,
          match: { select: { id: true, description: true, playedAt: true } },
          associatedMatches: {
            include: {
              match: {
                select: { id: true, description: true, playedAt: true },
              },
            },
          },
        },
      });
      if (!feedback) throw new NotFoundException("Feedback not found");
      const link = feedback.feedbackLink;
      if (feedback.reviewerId !== actor || feedback.recipientId === actor)
        throw new ForbiddenException("Only the designated reviewer may decide");
      if (
        !feedback.approvalRequired ||
        (!link && !feedback.submittedById) ||
        (link &&
          ((link.assignedReviewerId !== null &&
            link.assignedReviewerId !== actor) ||
            link.recipientId !== feedback.recipientId ||
            link.sportId !== feedback.sportId ||
            (link.requestMatches?.length
              ? link.mode === "INDIVIDUAL_MATCHES"
                ? !link.requestMatches.some(
                    (row) => row.matchId === feedback.matchId,
                  ) || feedback.associatedMatches.length > 0
                : feedback.matchId !== null ||
                  feedback.associatedMatches.length === 0 ||
                  feedback.associatedMatches.some(
                    (row) =>
                      !link.requestMatches.some(
                        (scope) => scope.matchId === row.matchId,
                      ),
                  )
              : link.matchId !== feedback.matchId)))
      )
        throw new BadRequestException(
          "Feedback has no matching reviewer assignment",
        );
      if (!feedback.submittedAt)
        throw new BadRequestException(
          "Only submitted reviews can be approved or rejected",
        );
      const target = approve ? "PUBLISHED" : "REJECTED";
      if (
        (approve &&
          feedback.approvedById === actor &&
          feedback.approvedAt &&
          feedback.status === target) ||
        (!approve &&
          feedback.rejectedById === actor &&
          feedback.rejectedAt &&
          feedback.status === target)
      )
        return feedback;
      if (feedback.status !== "PENDING")
        throw new BadRequestException("Feedback has already been processed");
      if (approve && link?.revokedAt)
        throw new BadRequestException("This feedback link was revoked");
      if (approve) {
        const activeSkills = await tx.feedbackRating.findMany({
          where: { feedbackId: id, skill: { active: true } },
          select: { skillId: true },
        });
        const initialized = await tx.playerInternalRating.count({
          where: {
            userId: feedback.recipientId,
            skillId: { in: activeSkills.map((row) => row.skillId) },
          },
        });
        if (initialized !== activeSkills.length)
          throw new BadRequestException(
            "The recipient’s internal ratings must be initialized before approval",
          );
      }
      const purposeEvents = approve
        ? await tx.feedbackPrivacyEvent.findMany({
            where: {
              feedbackId: id,
              actorId: actor,
              purpose: { in: ["PRIVATE_ANALYTICS", "PRIVATE_COACHING"] },
            },
            orderBy: { occurredAt: "desc" },
          })
        : [];
      const denied = (purpose: string) =>
        purposeEvents.find((e) => e.purpose === purpose)?.allowed === false;
      const decided = await tx.feedback.update({
        where: { id },
        data: approve
          ? {
              status: "PUBLISHED",
              approvedAt: new Date(),
              approvedById: actor,
              ...(!denied("PRIVATE_ANALYTICS")
                ? {
                    privateAnalyticsAllowed: true,
                    privateAnalyticsConsentAt: new Date(),
                  }
                : {}),
              privacyNoticeVersion: PRIVACY_NOTICE_VERSION,
              ...(authorAi && !denied("PRIVATE_COACHING")
                ? {
                    privateCoachingAllowed: true,
                    privateCoachingConsentAt: new Date(),
                  }
                : {}),
              ...(feedback.authorCommentSharingAllowed &&
              (await policy.allows(
                feedback.recipientId,
                "showApprovedFeedback",
              ))
                ? { recipientSharingAuthorizedAt: new Date() }
                : {}),
            }
          : {
              status: "REJECTED",
              rejectedAt: new Date(),
              rejectedById: actor,
              rejectionReason: reason?.trim() || null,
            },
      });
      if (approve)
        await privacyEvents(
          tx,
          decided,
          actor,
          "REGISTERED_APPROVAL",
          feedback,
        );
      if (approve) await this.internal.syncFeedback(tx, id);
      return tx.feedback.findUniqueOrThrow({
        where: { id },
        include: {
          ratings: true,
          reviewerSkillSnapshots: true,
          associatedMatches: {
            include: {
              match: {
                select: { id: true, description: true, playedAt: true },
              },
            },
          },
        },
      });
    });
  }
  async update(actor: string, input: UpdateFeedbackInput) {
    if (input.ratings?.some((r) => !isFeedbackRating(r.rating)))
      throw new BadRequestException(
        "Ratings must be from 1.0 to 5.0 in increments of 0.1",
      );
    return ratingTransaction(this.db, async (tx) => {
      if (input.ratings) await ensureDecimalFeedbackStorage(tx, input.ratings);
      const old = await tx.feedback.findUnique({
        where: { id: input.id },
        include: { ratings: true },
      });
      if (!old) throw new NotFoundException();
      if (old.reviewerId !== actor)
        throw new ForbiddenException(
          "Only the registered reviewer can edit feedback",
        );
      if (
        old.approvalRequired &&
        (old.status !== "PUBLISHED" ||
          (input.status && input.status !== old.status))
      )
        throw new BadRequestException(
          "Use approval or rejection to process assigned feedback",
        );
      if (!old.approvalRequired && input.status === "REJECTED")
        throw new BadRequestException(
          "Rejection is only available for assigned feedback",
        );
      const { id, ratings, ...data } = input;
      await tx.feedback.update({
        where: { id },
        data: {
          ...data,
          ...(input.overallComment !== undefined || ratings !== undefined
            ? { recipientSharingAuthorizedAt: null }
            : {}),
        },
      });
      if (ratings) {
        if (new Set(ratings.map((r) => r.skillId)).size !== ratings.length)
          throw new BadRequestException("Duplicate skill rating");
        const count = await tx.skill.count({
          where: {
            id: { in: ratings.map((r) => r.skillId) },
            sportId: old.sportId,
          },
        });
        if (count !== ratings.length)
          throw new BadRequestException("A skill belongs to another sport");
        await tx.feedbackRating.deleteMany({
          where: {
            feedbackId: id,
            skillId: { notIn: ratings.map((r) => r.skillId) },
          },
        });
        for (const r of ratings) {
          const where = {
            feedbackId_skillId: { feedbackId: id, skillId: r.skillId },
          };
          if (old.ratings.some((saved) => saved.skillId === r.skillId)) {
            // Editing scores/comments must not replace the submission snapshot.
            await tx.feedbackRating.update({
              where,
              data: { rating: r.rating, comment: r.comment },
            });
          } else {
            await tx.feedbackRating.create({
              data: {
                feedbackId: id,
                skillId: r.skillId,
                rating: r.rating,
                comment: r.comment,
                ...(await this.internal.snapshotReviewerInfluence(
                  tx,
                  old.reviewerId,
                  r.skillId,
                )),
              },
            });
          }
        }
      }
      await this.internal.syncFeedback(tx, id);
      return tx.feedback.findUniqueOrThrow({
        where: { id },
        include: {
          ratings: true,
          reviewerSkillSnapshots: true,
          associatedMatches: {
            include: {
              match: {
                select: { id: true, description: true, playedAt: true },
              },
            },
          },
        },
      });
    });
  }
  async delete(actor: string, id: string) {
    return ratingTransaction(this.db, async (tx) => {
      const f = await tx.feedback.findUnique({ where: { id } });
      if (!f) throw new NotFoundException();
      if (f.approvalRequired && f.status !== "PUBLISHED")
        throw new BadRequestException(
          "Pending and rejected drafts must be retained for review",
        );
      if (f.reviewerId !== actor && f.recipientId !== actor)
        throw new ForbiddenException();
      await tx.feedback.update({
        where: { id },
        data: { status: FeedbackStatus.DELETED, overallComment: null },
      });
      await this.internal.syncFeedback(tx, id);
      return tx.feedback.findUniqueOrThrow({
        where: { id },
        include: {
          ratings: true,
          reviewerSkillSnapshots: true,
          associatedMatches: {
            include: {
              match: {
                select: { id: true, description: true, playedAt: true },
              },
            },
          },
        },
      });
    });
  }
  async personalMatchPage(actor:string,matchId:string,direction:string,cursor?:string){
    if(!isUUID(matchId)||!['RECEIVED','GIVEN'].includes(direction)||cursor&&!isUUID(cursor))throw new BadRequestException("Invalid match feedback page");
    const where:Prisma.FeedbackWhereInput={status:{not:"DELETED"},AND:[
      {OR:[{matchId},{associatedMatches:{some:{matchId}}}]},
      direction==="RECEIVED"?{recipientId:actor,OR:[{approvalRequired:false},{status:"PUBLISHED"}]}:{reviewerId:actor,OR:[{approvalRequired:false},{submittedById:actor},{approvedById:actor}]},
    ]};
    const [totalCount,rows]=await this.db.$transaction(async tx=>{
      if(cursor&&!await tx.feedback.findFirst({where:{...where,id:cursor},select:{id:true}}))throw new BadRequestException("Invalid page cursor");
      return Promise.all([tx.feedback.count({where}),tx.feedback.findMany({where,include:{ratings:true,reviewerSkillSnapshots:true,match:{select:{id:true,playedAt:true,description:true}},associatedMatches:{include:{match:{select:{id:true,playedAt:true,description:true}}}}},orderBy:[{createdAt:"desc"},{id:"desc"}],take:11,...(cursor?{cursor:{id:cursor},skip:1}:{})})]);
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
    const names=await this.users.getUsersByIds([...new Set(rows.flatMap(r=>[r.recipientId,...(r.reviewerId?[r.reviewerId]:[])]))]);
    return {totalCount,nextCursor:rows.length>10?rows[9].id:null,items:rows.slice(0,10).map(r=>({...this.privateView(r,actor),recipientUsername:names.get(r.recipientId)?.username??"Deleted player",reviewerUsername:r.reviewerId?names.get(r.reviewerId)?.username??"Deleted player":null}))};
  }
  async get(actor: string, id: string) {
    const f = await this.db.feedback.findUnique({
      where: { id },
      include: {
        ratings: true,
        reviewerSkillSnapshots: true,
        match: { select: { id: true, description: true, playedAt: true } },
        associatedMatches: {
          include: {
            match: { select: { id: true, description: true, playedAt: true } },
          },
        },
      },
    });
    if (!f) throw new NotFoundException();
    if (
      f.approvalRequired &&
      f.status !== "PUBLISHED" &&
      actor !== f.reviewerId
    )
      throw new ForbiddenException();
    if (actor !== f.recipientId && actor !== f.reviewerId)
      throw new ForbiddenException();
    const names=await this.users.getUsersByIds([f.recipientId,...(f.reviewerId?[f.reviewerId]:[])]);
    return {...this.privateView(f, actor),recipientUsername:names.get(f.recipientId)?.username??"Deleted player",reviewerUsername:f.reviewerId?names.get(f.reviewerId)?.username??"Deleted player":null};
  }
  received(
    actor: string,
    cursor?: string,
    matchOnly?: boolean,
    createdFrom?: Date,
    createdBefore?: Date,
    matchId?: string,
  ) {
    const bounds = dateRangeBounds(createdFrom, createdBefore);
    return this.list(
      {
        recipientId: actor,
        OR: [{ approvalRequired: false }, { status: "PUBLISHED" }],
        ...(bounds ? { createdAt: bounds } : {}),
        AND: [
          ...(matchId
            ? [
                {
                  OR: [
                    { matchId },
                    { associatedMatches: { some: { matchId } } },
                  ],
                },
              ]
            : []),
          ...(matchOnly == null
            ? []
            : [
                matchOnly
                  ? {
                      OR: [
                        { matchId: { not: null } },
                        { associatedMatches: { some: {} } },
                      ],
                    }
                  : { matchId: null, associatedMatches: { none: {} } },
              ]),
        ],
      },
      actor,
      cursor,
    );
  }
  submitted(actor: string, cursor?: string, matchId?: string) {
    return this.list(
      {
        reviewerId: actor,
        ...(matchId
          ? { OR: [{ matchId }, { associatedMatches: { some: { matchId } } }] }
          : {}),
      },
      actor,
      cursor,
    );
  }
  private async list(
    where: Prisma.FeedbackWhereInput,
    actor: string,
    cursor?: string,
  ) {
    const rows = await this.db.feedback.findMany({
      where: { ...where, status: { not: FeedbackStatus.DELETED } },
      include: {
        ratings: true,
        reviewerSkillSnapshots: true,
        match: { select: { id: true, description: true, playedAt: true } },
        associatedMatches: {
          include: {
            match: { select: { id: true, description: true, playedAt: true } },
          },
        },
      },
      take: 11,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    const names=await this.users.getUsersByIds([...new Set(rows.flatMap(r=>[r.recipientId,...(r.reviewerId?[r.reviewerId]:[])]))]);
    return rows.map(r=>({...this.privateView(r,actor),recipientUsername:names.get(r.recipientId)?.username??"Deleted player",reviewerUsername:r.reviewerId?names.get(r.reviewerId)?.username??"Deleted player":null}));
  }
  private privateView<
    T extends {
      reviewerId: string | null;
      reviewer?: {
        username: string;
      } | null;
      reviewerSkillSnapshots: any[];
      reviewerOverallLevelAtSubmission: string | null;
      reviewerSnapshotCapturedAt: Date | null;
    },
  >(f: T, actor: string): T {
    const view = { ...f, reviewerUsername: null };
    if (f.reviewerId === actor) return view;
    return {
      ...view,
      reviewerSkillSnapshots: [],
      reviewerOverallLevelAtSubmission: null,
      reviewerSnapshotCapturedAt: null,
    };
  }
}
