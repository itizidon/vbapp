import { cleanupPrivacyArtifacts } from "../../src/privacy/cleanup";
import { AnalyticsResolver } from "../../src/analytics/analytics.resolver";
import { AiCoachService } from "../../src/ai-coach/service";
import { FeedbackPrivacyService } from "../../src/feedback/privacy";
import { TrainingRecommendations } from "../../src/training/recommendations.service";
import {
  TestDatabase,
  createFixtureUser,
  fixtureUsers,
  clerkToken,
} from "../helpers/clerk-fixtures";
import { ClerkUserService } from "../../src/auth/clerk/users";
import { FeedbackPrivacyPreferencesService } from "../../src/privacy/service";
import { FeedbackPrivacyPolicyService } from "../../src/privacy/policy";
import { FeedbackPublicPrivacyResolver } from "../../src/privacy/public.resolver";
import { FeedbackProcessingWorker } from "../../src/feedback-processing/worker";
import { FeedbackAnalysisService } from "../../src/feedback-analysis/service";
import { rebuildOneProfile } from "../../src/feedback-processing/profiles";
import { CoachTools } from "../../src/ai-coach/tools";
import { FeedbackService } from "../../src/feedback/feedback.service";
import { JwtService } from "@nestjs/jwt";
import { randomUUID } from "node:crypto";
const url = process.env.TEST_DATABASE_URL;
(url ? describe : describe.skip)(
  "account privacy across SQL, live Clerk, workers, retrieval and caches",
  () => {
    let db: TestDatabase,
      users: ClerkUserService,
      settings: FeedbackPrivacyPreferencesService,
      policy: FeedbackPrivacyPolicyService,
      publicApi: FeedbackPublicPrivacyResolver;
    let recipient: string,
      author: string,
      viewer: string,
      sportId: string,
      skillId: string,
      matchId: string;
    const granted = {
      privateAnalyticsAllowed: true,
      privateCoachingAllowed: true,
      privateAnalyticsConsentAt: new Date(),
      privateCoachingConsentAt: new Date(),
      privacyNoticeVersion: "feedback-privacy-v1",
    };
    beforeAll(async () => {
      db = new TestDatabase({ datasources: { db: { url } } });
      users = new ClerkUserService(db as never);
      settings = new FeedbackPrivacyPreferencesService(db as never, users);
      policy = new FeedbackPrivacyPolicyService(db, users);
      publicApi = new FeedbackPublicPrivacyResolver(db as never, users);
      sportId = (
        await db.sport.findUniqueOrThrow({
          where: { slug: "beach-volleyball" },
        })
      ).id;
      skillId = (
        await db.skill.findUniqueOrThrow({
          where: { sportId_slug: { sportId, slug: "passing" } },
        })
      ).id;
    });
    beforeEach(async () => {
      [recipient, author, viewer] = Array.from(
        { length: 3 },
        () => createFixtureUser({ isPublic: true }).id,
      );
      const match = await db.match.create({
        data: {
          sportId,
          createdById: recipient,
          playedAt: new Date(),
          status: "COMPLETED",
          participants: { create: [{ userId: recipient }, { userId: viewer }] },
        },
      });
      matchId = match.id;
    });
    afterAll(() => db.$disconnect());
    async function optIn() {
      await settings.update(recipient, {
        allowAiAnalysisOfReceivedFeedback: true,
      });
      await settings.update(author, { allowAiAnalysisOfWrittenFeedback: true });
    }
    async function feedback(extra: any = {}) {
      return db.feedback.create({
        data: {
          recipientId: recipient,
          reviewerId: author,
          submittedById: author,
          submittedAt: new Date(),
          approvedAt: new Date(),
          approvedById: author,
          status: "PUBLISHED",
          sportId,
          matchId,
          overallComment: "Stable platform",
          ...granted,
          ...extra,
          ratings: {
            create: { skillId, rating: 4, comment: "Stable platform" },
          },
        },
      });
    }
    function worker(onExtract?: () => Promise<void>) {
      const extract = jest.fn(async () => {
        await onExtract?.();
        return {
          value: {
            moderation: "ALLOW",
            observations: [
              {
                sourceKey: "overall",
                skill: "passing",
                theme: "platform_control",
                sentiment: "positive",
                evidence: "Stable platform",
              },
            ],
          },
          inputTokens: 10,
          outputTokens: 10,
        };
      });
      const embed = jest.fn(async () => [1, ...Array(1535).fill(0)]);
      return {
        extract,
        embed,
        instance: new FeedbackProcessingWorker(
          db,
          { provider: "test", modelVersion: "privacy-test", extract },
          {
            provider: "test",
            model: "privacy",
            modelVersion: "1",
            dimensions: 1536,
            embed,
          },
          { playerId: recipient },
        ),
      };
    }
    async function pendingSource() {
      await optIn();
      const row = await feedback();
      return row;
    }
    it("reproduces checked saved choices after rollout, then restores the audit only on explicit reapplication", async () => {
      const person = fixtureUsers.get(recipient)!;
      person.privateMetadata.feedbackPrivacy = { version: 1, policyVersion: "1", showApprovedFeedback: true, showPublicSkillRatings: true, allowAiAnalysisOfReceivedFeedback: true, allowAiAnalysisOfWrittenFeedback: true };
      const original = await settings.get(recipient);
      expect(original.allowAiAnalysisOfReceivedFeedback).toBe(true);
      expect((await policy.coachingStatus(recipient)).code).toBe("SYNC_REQUIRED");
      expect(await policy.ensurePlayerCurrent(recipient)).toBe(false);
      expect(await db.privacyPreferenceEvent.count({where:{clerkUserId:recipient}})).toBe(0);
      await settings.update(recipient, {
        showApprovedFeedback: original.showApprovedFeedback,
        showPublicSkillRatings: original.showPublicSkillRatings,
        allowAiAnalysisOfReceivedFeedback: original.allowAiAnalysisOfReceivedFeedback,
        allowAiAnalysisOfWrittenFeedback: original.allowAiAnalysisOfWrittenFeedback,
      });
      expect((await policy.coachingStatus(recipient)).code).toBe("READY");
      expect(await policy.ensurePlayerCurrent(recipient)).toBe(true);
      const reapplied = await settings.get(recipient);
      for (const key of ["showApprovedFeedback", "showPublicSkillRatings", "allowAiAnalysisOfReceivedFeedback", "allowAiAnalysisOfWrittenFeedback"] as const)
        expect(reapplied[key]).toBe(original[key]);
      expect(await db.privacyPreferenceEvent.count({where:{clerkUserId:recipient,status:"APPLIED"}})).toBe(4);
    });
    it("new accounts default off and old review grants cannot authorize paid processing", async () => {
      const row = await feedback();
      expect(await settings.get(recipient)).toMatchObject({
        allowAiAnalysisOfReceivedFeedback: false,
        allowAiAnalysisOfWrittenFeedback: false,
        showApprovedFeedback: false,
        showPublicSkillRatings: false,
      });
      expect((await policy.canAnalyzeFeedback(row)).eligible).toBe(false);
      const w = worker();
      await w.instance.extractOne();
      expect(w.extract).not.toHaveBeenCalled();
    });
    it("requires BOTH accounts, retains record grants, and treats guest missing consent as denied", async () => {
      await settings.update(recipient, {
        allowAiAnalysisOfReceivedFeedback: true,
      });
      const row = await feedback();
      expect((await policy.canAnalyzeFeedback(row)).eligible).toBe(false);
      await settings.update(author, { allowAiAnalysisOfWrittenFeedback: true });
      expect((await policy.canAnalyzeFeedback(row)).eligible).toBe(true);
      const guest = await feedback({
        reviewerId: null,
        guestName: "Guest reviewer",
        submittedById: null,
        approvedById: null,
        approvedAt: null,
        privateCoachingAllowed: false,
      });
      expect((await policy.canAnalyzeFeedback(guest)).eligible).toBe(false);
      const pending = await feedback({
        matchId: null, // Separate general review; match duplicates are no longer permitted.
        status: "PENDING",
        approvalRequired: true,
        approvedAt: null,
        approvedById: null,
      });
      expect((await policy.canAnalyzeFeedback(pending)).eligible).toBe(false);
      const disclosed = await db.feedback.update({
        where: { id: pending.id },
        data: {
          pendingAiAllowed: true,
          pendingAiConsentAt: new Date(),
          pendingAiNoticeVersion: "pending-ai-disclosure-v1",
        },
      });
      expect((await policy.canAnalyzeFeedback(disclosed)).eligible).toBe(true);
    });
    it("revocation after enqueue blocks extraction and keeps numerical rating records intact", async () => {
      const row = await pendingSource(),
        before = await db.feedbackRating.count({
          where: { feedbackId: row.id },
        }),
        events = await db.playerInternalRatingEvent.count({
          where: { userId: recipient },
        });
      await settings.update(author, {
        allowAiAnalysisOfWrittenFeedback: false,
      });
      const w = worker();
      await w.instance.extractOne();
      expect(w.extract).not.toHaveBeenCalled();
      expect(
        await db.feedbackRating.count({ where: { feedbackId: row.id } }),
      ).toBe(before);
      expect(
        await db.playerInternalRatingEvent.count({
          where: { userId: recipient },
        }),
      ).toBe(events);
      expect(
        (
          await db.feedbackAnalysisJob.findUniqueOrThrow({
            where: { feedbackId: row.id },
          })
        ).status,
      ).toBe("SKIPPED");
    });
    it("discards an in-flight extraction after permission withdrawal", async () => {
      const row = await pendingSource();
      const w = worker(async () => {
        await settings.update(author, {
          allowAiAnalysisOfWrittenFeedback: false,
        });
      });
      await w.instance.extractOne();
      expect(w.extract).toHaveBeenCalledTimes(1);
      expect(
        await db.feedbackObservation.count({ where: { feedbackId: row.id } }),
      ).toBe(0);
      await w.instance.embedOne();
      expect(w.embed).not.toHaveBeenCalled();
    });
    it("retains observations but discards an in-flight embedding after revocation", async () => {
      const row = await pendingSource(),
        w = worker();
      await w.instance.extractOne();
      const embed = jest.fn(async () => {
        await settings.update(author, {
          allowAiAnalysisOfWrittenFeedback: false,
        });
        return [1, ...Array(1535).fill(0)];
      });
      const embedding = new FeedbackProcessingWorker(
        db,
        null,
        {
          provider: "test",
          model: "privacy",
          modelVersion: "1",
          dimensions: 1536,
          embed,
        },
        { playerId: recipient },
      );
      expect(await embedding.embedOne()).toBe(true);
      expect(embed).toHaveBeenCalledTimes(1);
      expect(
        await db.feedbackObservation.count({ where: { feedbackId: row.id } }),
      ).toBe(1);
      const [vectors] = await db.$queryRaw<
        { count: number }[]
      >`SELECT count(*)::int AS count FROM "FeedbackObservationEmbedding" e JOIN "FeedbackObservation" o ON o.id=e."observationId" WHERE o."feedbackId"=${row.id}::uuid`;
      expect(vectors.count).toBe(0);
      const job = await db.feedbackAnalysisJob.findUniqueOrThrow({
        where: { feedbackId: row.id },
      });
      expect(job.status).toBe("SKIPPED");
      expect(job.errorCode).toBe("PRIVACY_CLEANUP_PENDING");
    });
    it("extracts/embeds when permitted, then quarantines retained vectors and mixed cached profiles/answers on author withdrawal", async () => {
      const row = await pendingSource(),
        w = worker();
      await w.instance.extractOne();
      expect(w.extract).toHaveBeenCalledTimes(1);
      await w.instance.embedOne();
      expect(w.embed).toHaveBeenCalledTimes(1);
      expect(
        await db.feedbackObservation.count({ where: { feedbackId: row.id } }),
      ).toBeGreaterThan(0);
      const conversation = await db.aiCoachConversation.create({
        data: {
          userId: recipient,
          sportId,
          title: "Private",
          expiresAt: new Date(Date.now() + 86400000),
        },
      });
      await db.aiCoachTurn.create({
        data: {
          userId: recipient,
          conversationId: conversation.id,
          clientRequestId: randomUUID(),
          requestHash: "test",
          question: "How can I improve?",
          promptVersion: "test",
          status: "COMPLETED",
          response: { message: "Mixed summary from feedback" },
        },
      });
      await settings.update(author, {
        allowAiAnalysisOfWrittenFeedback: false,
      });
      expect(
        await db.feedbackObservation.count({ where: { feedbackId: row.id } }),
      ).toBeGreaterThan(0);
      const [vectors] = await db.$queryRaw<
        { count: number }[]
      >`SELECT count(*)::int AS count FROM "FeedbackObservationEmbedding" e JOIN "FeedbackObservation" o ON o.id=e."observationId" WHERE o."feedbackId"=${row.id}::uuid`;
      expect(vectors.count).toBeGreaterThan(0);
      const turn = await db.aiCoachTurn.findFirstOrThrow({
        where: { userId: recipient },
      });
      expect(turn.response).toEqual({ message: "Mixed summary from feedback" });
      expect(turn.errorCode).toBe("OUTDATED");
      expect(turn.status).toBe("FAILED");
      const messages = await new AiCoachService(
        db as never,
        new FeedbackAnalysisService(db as never),
        {} as never,
        {} as never,
        new CoachTools(db as never, {} as never),
        users,
      ).messages(recipient, conversation.id);
      expect(JSON.stringify(messages)).not.toContain(
        "Mixed summary from feedback",
      );
      const tools = new CoachTools(db as never, {} as never);
      expect(
        await tools.observationsByIds(
          recipient,
          sportId,
          (
            await db.feedbackObservation.findMany({
              where: { feedbackId: row.id },
              select: { id: true },
            })
          ).map((o) => o.id),
        ),
      ).toEqual([]);
    });
    it("reviewing unchanged saved AI choices preserves current eligible observations and jobs", async () => {
      const row = await pendingSource(),
        w = worker();
      await w.instance.extractOne();
      await w.instance.embedOne();
      const job = await db.feedbackAnalysisJob.findUniqueOrThrow({
          where: { feedbackId: row.id },
        }),
        prefs = await settings.get(recipient);
      await settings.update(recipient, {
        showApprovedFeedback: prefs.showApprovedFeedback,
        showPublicSkillRatings: prefs.showPublicSkillRatings,
        allowAiAnalysisOfReceivedFeedback:
          prefs.allowAiAnalysisOfReceivedFeedback,
        allowAiAnalysisOfWrittenFeedback:
          prefs.allowAiAnalysisOfWrittenFeedback,
        reviewNoticeVersion: 1,
      });
      const current = await db.feedbackAnalysisJob.findUniqueOrThrow({
        where: { feedbackId: row.id },
      });
      expect(current.generation).toBe(job.generation);
      expect(current.status).toBe("COMPLETED");
      const [visible] = await db.$queryRaw<
        { count: number }[]
      >`SELECT count(*)::int AS count FROM "EligibleFeedbackObservation" WHERE "feedbackId"=${row.id}::uuid`;
      expect(visible.count).toBe(1);
      expect((await settings.notice(recipient)).shouldShow).toBe(false);
    });
    it("keeps rollout cleanup read-only by default and removes only disallowed optional artifacts when explicitly executed", async () => {
      const row = await pendingSource(),
        w = worker();
      await w.instance.extractOne();
      await w.instance.embedOne();
      const original = await db.feedback.findUniqueOrThrow({
          where: { id: row.id },
        }),
        ratings = await db.feedbackRating.findMany({
          where: { feedbackId: row.id },
        });
      await settings.update(author, {
        allowAiAnalysisOfWrittenFeedback: false,
      });
      const options: any = {
        playerId: recipient,
        batchSize: 10,
        execute: false,
      };
      const preview = await cleanupPrivacyArtifacts(db, options, users);
      expect(preview.candidates).toBe(1);
      expect(preview.cleaned).toBe(0);
      expect(
        await db.feedbackObservation.count({ where: { feedbackId: row.id } }),
      ).toBe(1);
      const result = await cleanupPrivacyArtifacts(
        db,
        { ...options, execute: true },
        users,
      );
      expect(result.cleaned).toBe(1);
      expect(
        await db.feedbackObservation.count({ where: { feedbackId: row.id } }),
      ).toBe(0);
      expect(await db.feedback.findUnique({ where: { id: row.id } })).toEqual(
        original,
      );
      expect(
        await db.feedbackRating.findMany({ where: { feedbackId: row.id } }),
      ).toEqual(ratings);
      expect(
        (
          await cleanupPrivacyArtifacts(
            db,
            { ...options, execute: true },
            users,
          )
        ).candidates,
      ).toBe(0);
    });
    it("all four settings OFF preserves approval, legacy permissions, internal rating updates and private numerical analytics", async () => {
      for (const id of [recipient, author])
        await db.playerInternalRating.create({
          data: { userId: id, skillId, initialRating: 3, currentRating: 3 },
        });
      const service = new FeedbackService(
        db as never,
        new JwtService({ secret: "test" }),
      );
      const pending = await service.submit(viewer, {
        recipientId: recipient,
        sportId,
        assignedReviewerId: author,
        analyticsAllowed: true,
        evidenceAllowed: true,
        ratings: [{ skillId, rating: 4 }],
      });
      expect(pending.status).toBe("PENDING");
      expect(
        (await settings.get(recipient)).allowAiAnalysisOfReceivedFeedback,
      ).toBe(false);
      const approved = await service.decide(author, pending.id, true);
      expect(approved.status).toBe("PUBLISHED");
      expect(approved.analyticsAllowed).toBe(true);
      expect(approved.evidenceAllowed).toBe(true);
      expect((await service.get(recipient, pending.id)).id).toBe(pending.id);
      expect(
        Number(
          (
            await db.playerInternalRating.findUniqueOrThrow({
              where: { userId_skillId: { userId: recipient, skillId } },
            })
          ).currentRating,
        ),
      ).toBeGreaterThan(3);
      const privateRatings = await new AnalyticsResolver(
        db as never,
      ).userSkillRatings({ id: recipient } as any, recipient, sportId);
      expect(privateRatings[0].average).toBe(4);
      const w = worker();
      await w.instance.extractOne();
      expect(w.extract).not.toHaveBeenCalled();
    });
    it("checks live Clerk even when the SQL audit projection still permits, and reconciles an external author opt-out", async () => {
      await pendingSource();
      fixtureUsers.get(
        author,
      ).privateMetadata.feedbackPrivacy.allowAiAnalysisOfWrittenFeedback =
        false;
      expect(await policy.ensurePlayerCurrent(recipient)).toBe(false);
      const [count] = await db.$queryRaw<
        { count: number }[]
      >`SELECT count(*)::int AS count FROM "AnalysisEligibleFeedback" WHERE "recipientId"=${recipient}`;
      expect(count.count).toBe(0);
    });
    it("re-enabling does not authorize historical no-consent feedback or restore old artifacts", async () => {
      await optIn();
      const row = await feedback({ privateCoachingAllowed: false });
      await settings.update(author, {
        allowAiAnalysisOfWrittenFeedback: false,
      });
      await settings.update(author, { allowAiAnalysisOfWrittenFeedback: true });
      expect((await policy.canAnalyzeFeedback(row)).eligible).toBe(false);
      const w = worker();
      await w.instance.extractOne();
      expect(w.extract).not.toHaveBeenCalled();
    });
    it("blocks mixed caches and RAG while an author's cross-store cleanup is pending", async () => {
      await pendingSource();
      expect(await rebuildOneProfile(db, recipient, sportId)).toBe(true);
      await db.privacyPreferenceEvent.create({
        data: {
          clerkUserId: author,
          preferenceKey: "allowAiAnalysisOfWrittenFeedback",
          previousValue: true,
          newValue: false,
          requestId: randomUUID(),
          status: "PENDING",
        },
      });
      // Simulate the gap between intent, authoritative Clerk write, and downstream cleanup.
      const cached = await db.playerFeedbackAnalysisProfile.findUniqueOrThrow({
        where: { userId_sportId: { userId: recipient, sportId } },
      });
      expect(cached.stale).toBe(false);
      expect(await policy.ensurePlayerCurrent(recipient)).toBe(false);
      await expect(
        new FeedbackAnalysisService(db as never).get(recipient, sportId),
      ).rejects.toThrow();
      expect(
        await new CoachTools(db as never, {} as never).observationsByIds(
          recipient,
          sportId,
          [randomUUID()],
        ),
      ).toEqual([]);
    });
    it("rebuilds ratings-only profiles without comments or embeddings", async () => {
      await optIn();
      await feedback({
        overallComment: null,
        ratings: { create: { skillId, rating: 4 } },
      });
      expect(await rebuildOneProfile(db, recipient, sportId)).toBe(true);
      const analysis = await new FeedbackAnalysisService(db as never).get(
        recipient,
        sportId,
      );
      expect(analysis.state).toBe("READY");
      expect(analysis.profile?.totalEligibleFeedbackCount).toBe(1);
    });
    it("keeps historical private comments private, gates author sharing, and hides authorized comments immediately when disabled", async () => {
      const old = await feedback();
      await settings.update(recipient, { showApprovedFeedback: true });
      expect(
        (await publicApi.matchFeedbackComments({ id: viewer } as any, matchId))
          .items,
      ).toHaveLength(0);
      const row = await feedback({
        reviewerId: viewer, submittedById: viewer, approvedById: viewer,
        authorCommentSharingAllowed: true,
        recipientSharingAuthorizedAt: new Date(),
      });
      let page = await publicApi.matchFeedbackComments(
        { id: viewer } as any,
        matchId,
      );
      expect(page.items.map((x) => x.id)).toEqual([row.id]);
      expect(page.items[0]).not.toHaveProperty("reviewerId");
      expect(page.items[0]).not.toHaveProperty("guestName");
      await settings.update(recipient, { showApprovedFeedback: false });
      expect(
        (await publicApi.matchFeedbackComments({ id: viewer } as any, matchId))
          .items,
      ).toHaveLength(0);
      await settings.update(recipient, { showApprovedFeedback: true });
      page = await publicApi.matchFeedbackComments(
        { id: viewer } as any,
        matchId,
      );
      expect(page.items.map((x) => x.id)).toEqual([row.id]);
      expect(page.items.map((x) => x.id)).not.toContain(old.id);
      const stranger = createFixtureUser().id;
      await expect(
        publicApi.matchFeedbackComments({ id: stranger } as any, matchId),
      ).rejects.toThrow();
    });
    it.each(["PENDING", "HIDDEN", "DELETED", "REJECTED"])(
      "never shares %s feedback",
      async (status) => {
        await settings.update(recipient, { showApprovedFeedback: true });
        await feedback({
          status,
          authorCommentSharingAllowed: true,
          recipientSharingAuthorizedAt: new Date(),
        });
        expect(
          (
            await publicApi.matchFeedbackComments(
              { id: viewer } as any,
              matchId,
            )
          ).items,
        ).toHaveLength(0);
      },
    );
    it("does not use cached feedback themes for drill recommendations after a live recipient opt-out", async () => {
      await pendingSource();
      expect(await rebuildOneProfile(db, recipient, sportId)).toBe(true);
      fixtureUsers.get(
        recipient,
      ).privateMetadata.feedbackPrivacy.allowAiAnalysisOfReceivedFeedback =
        false;
      const read = jest.spyOn(db.playerFeedbackAnalysisProfile, "findUnique");
      try {
        const recommendations = new TrainingRecommendations(
          db as never,
          { owner: async () => {}, users } as never,
          {} as never,
        );
        const result = await recommendations.getRecommendedDrillsForUser(
          recipient,
          recipient,
        );
        expect(Array.isArray(result)).toBe(true);
        expect(read).not.toHaveBeenCalled();
      } finally {
        read.mockRestore();
      }
    });
    it("public rating switches affect disclosure but preserve private ratings and values", async () => {
      await db.playerInternalRating.create({
        data: {
          userId: recipient,
          skillId,
          initialRating: 3,
          currentRating: 3,
        },
      });
      expect(
        await publicApi.publicPlayerSkillRatings(
          { id: viewer } as any,
          recipient,
          sportId,
        ),
      ).toEqual([]);
      await settings.update(recipient, { showPublicSkillRatings: true });
      expect(
        (
          await publicApi.publicPlayerSkillRatings(
            { id: viewer } as any,
            recipient,
            sportId,
          )
        )[0].rating,
      ).toBe(3);
      fixtureUsers.get(recipient).publicMetadata.bvbtips.isPublic = false;
      expect(
        await publicApi.publicPlayerSkillRatings(
          { id: viewer } as any,
          recipient,
          sportId,
        ),
      ).toEqual([]);
      expect(
        (
          await publicApi.publicPlayerSkillRatings(
            { id: recipient } as any,
            recipient,
            sportId,
          )
        )[0].rating,
      ).toBe(3);
    });
    it("direct private feedback-ID lookup remains private despite account sharing", async () => {
      await settings.update(recipient, { showApprovedFeedback: true });
      const row = await feedback({
        authorCommentSharingAllowed: true,
        recipientSharingAuthorizedAt: new Date(),
      });
      const service = new FeedbackService(
        db as never,
        new JwtService({ secret: "privacy-test" }),
      );
      await expect(service.get(viewer, row.id)).rejects.toThrow();
      expect((await service.get(recipient, row.id)).id).toBe(row.id);
    });
    it("author opt-out preserves the author's independently permitted received-feedback profile and queue", async () => {
      await optIn();
      await settings.update(author, {
        allowAiAnalysisOfReceivedFeedback: true,
      });
      await settings.update(viewer, { allowAiAnalysisOfWrittenFeedback: true });
      const own = await feedback({
        recipientId: author,
        reviewerId: viewer,
        submittedById: viewer,
        approvedById: viewer,
      });
      expect(await rebuildOneProfile(db, author, sportId)).toBe(true);
      const before = await db.playerFeedbackAnalysisProfile.findUniqueOrThrow({
        where: { userId_sportId: { userId: author, sportId } },
      });
      await settings.update(author, {
        allowAiAnalysisOfWrittenFeedback: false,
      });
      expect((await policy.canAnalyzeFeedback(own)).eligible).toBe(true);
      const after = await db.playerFeedbackAnalysisProfile.findUniqueOrThrow({
        where: { userId_sportId: { userId: author, sportId } },
      });
      expect(after.revision).toBe(before.revision);
      expect(after.stale).toBe(false);
      expect(
        (
          await db.feedbackAnalysisJob.findUniqueOrThrow({
            where: { feedbackId: own.id },
          })
        ).status,
      ).toBe("PENDING");
    });
    it("approval preserves a previously withdrawn per-review AI permission without changing account preferences", async () => {
      await optIn();
      await db.playerInternalRating.create({
        data: {
          userId: recipient,
          skillId,
          initialRating: 3,
          currentRating: 3,
        },
      });
      const row = await feedback({
        status: "PENDING",
        approvalRequired: true,
        approvedAt: null,
        approvedById: null,
        submittedById: viewer,
      });
      await new FeedbackPrivacyService(
        db as never,
        new JwtService({ secret: "test" }),
      ).update(author, { feedbackId: row.id, privateCoachingAllowed: false });
      const prefs = await settings.get(author);
      const service = new FeedbackService(
        db as never,
        new JwtService({ secret: "test" }),
      );
      const result = await service.decide(author, row.id, true);
      expect(result.status).toBe("PUBLISHED");
      expect(result.privateCoachingAllowed).toBe(false);
      expect(await settings.get(author)).toEqual(prefs);
    });
    it("authenticates GraphQL preference writes with signed Clerk sessions and rejects unknown metadata/invalid booleans", async () => {
      const saved = { ...process.env };
      process.env.DATABASE_URL = url;
      process.env.NODE_ENV = "test";
      const { Test } = await import("@nestjs/testing"),
        { AppModule } = await import("../../src/app.module"),
        { PrismaService } = await import("../../src/prisma/prisma.service"),
        { GraphQLSchemaHost } = await import("@nestjs/graphql"),
        { graphql } = await import("graphql"),
        { ValidationPipe } = await import("@nestjs/common");
      const module = await Test.createTestingModule({ imports: [AppModule] })
          .overrideProvider(PrismaService)
          .useValue(db)
          .compile(),
        app = module.createNestApplication();
      app.useGlobalPipes(
        new ValidationPipe({
          transform: true,
          whitelist: true,
          forbidNonWhitelisted: true,
        }),
      );
      await app.init();
      try {
        const schema = module.get(GraphQLSchemaHost).schema;
        const run = (actor: string | null, input: any) =>
          graphql({
            schema,
            source:
              "mutation($input:UpdateFeedbackPrivacyPreferencesInput!){updateFeedbackPrivacyPreferences(input:$input){showApprovedFeedback}}",
            variableValues: { input },
            contextValue: {
              req: {
                headers: actor
                  ? { authorization: `Bearer ${clerkToken(actor)}` }
                  : {},
                ip: "127.0.0.1",
              },
              res: { header: () => {}, setHeader: () => {} },
            },
          });
        expect(
          (await run(null, { showApprovedFeedback: true })).errors,
        ).toBeDefined();
        expect(
          (await run(author, { showApprovedFeedback: "true" })).errors,
        ).toBeDefined();
        expect(
          (await run(author, { showApprovedFeedback: true, userId: recipient }))
            .errors,
        ).toBeDefined();
        expect(
          (await run(author, { showApprovedFeedback: true })).errors,
        ).toBeUndefined();
        expect((await settings.get(recipient)).showApprovedFeedback).toBe(
          false,
        );
        const noticeQuery = (actor: string | null, source: string) =>
          graphql({
            schema,
            source,
            contextValue: {
              req: {
                headers: actor
                  ? { authorization: `Bearer ${clerkToken(actor)}` }
                  : {},
                ip: "127.0.0.1",
              },
              res: { header: () => {}, setHeader: () => {} },
            },
          });
        expect(
          (await noticeQuery(null, "{myFeedbackPrivacyNotice{shouldShow}} "))
            .errors,
        ).toBeDefined();
        expect(
          (
            await noticeQuery(
              author,
              "{myFeedbackPrivacyNotice{shouldShow preferences{showApprovedFeedback}}}",
            )
          ).data,
        ).toMatchObject({
          myFeedbackPrivacyNotice: {
            shouldShow: true,
            preferences: { showApprovedFeedback: true },
          },
        });
        expect(
          (
            await noticeQuery(
              author,
              "mutation{dismissFeedbackPrivacyNotice(version:1){shouldShow reviewedAt dismissedAt}}",
            )
          ).data,
        ).toMatchObject({
          dismissFeedbackPrivacyNotice: { shouldShow: false, reviewedAt: null },
        });
        expect((await settings.notice(recipient)).shouldShow).toBe(true);
        expect(
          (
            await new FeedbackPrivacyPreferencesService(
              db as never,
              users,
            ).notice(author)
          ).shouldShow,
        ).toBe(false);
        expect(
          (
            await run(author, {
              showPublicSkillRatings: true,
              reviewNoticeVersion: 2,
            })
          ).errors,
        ).toBeDefined();
        expect(
          (
            await run(recipient, {
              showApprovedFeedback: false,
              showPublicSkillRatings: false,
              allowAiAnalysisOfReceivedFeedback: false,
              allowAiAnalysisOfWrittenFeedback: false,
              reviewNoticeVersion: 1,
            })
          ).errors,
        ).toBeUndefined();
        expect((await settings.notice(recipient)).reviewedAt).toEqual(
          expect.any(String),
        );
      } finally {
        await app.close();
        process.env = saved;
      }
    }, 30000);
  },
);
