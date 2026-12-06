import { TestDatabase, createFixtureUser } from '../helpers/clerk-fixtures';
import { FeedbackService } from '../../src/feedback/feedback.service';
import { FeedbackPrivacyPolicyService } from '../../src/privacy/policy';
import { FeedbackPrivacyPreferencesService } from '../../src/privacy/service';
import { FeedbackPublicPrivacyResolver } from '../../src/privacy/public.resolver';
import { ClerkUserService } from '../../src/auth/clerk/users';
import { FeedbackPrivacyService } from '../../src/feedback/privacy';
import { privateAnalyticsWhere } from '../../src/feedback/private-eligibility';
import { randomUUID } from 'node:crypto';
import { FeedbackReviewMode } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import { guestPurpose } from '../../src/feedback/guest-authorization';
const url = process.env.TEST_DATABASE_URL;
(url ? describe : describe.skip)('guest and registered reviewer privacy boundaries', () => {
    let db: TestDatabase, s: FeedbackService, settings: FeedbackPrivacyPreferencesService, policy: FeedbackPrivacyPolicyService, recipient: string, author: string, viewer: string, sportId: string, skillId: string, matchId: string;
    const jwt = new JwtService({ secret: 'guest-integration-only' });
    beforeAll(async () => { db = new TestDatabase({ datasources: { db: { url } } }); const users = new ClerkUserService(db as never); s = new FeedbackService(db as never, jwt); settings = new FeedbackPrivacyPreferencesService(db as never, users); policy = new FeedbackPrivacyPolicyService(db, users); sportId = (await db.sport.findUniqueOrThrow({ where: { slug: 'beach-volleyball' } })).id; skillId = (await db.skill.findUniqueOrThrow({ where: { sportId_slug: { sportId, slug: 'passing' } } })).id; });
    beforeEach(async () => { [recipient, author, viewer] = Array.from({ length: 3 }, () => createFixtureUser({ isPublic: true }).id); matchId = (await db.match.create({ data: { createdById: recipient, sportId, status: 'COMPLETED', participants: { create: [{ userId: recipient, status: 'ACCEPTED' }, { userId: viewer, status: 'ACCEPTED' }] } } })).id; });
    afterAll(() => db.$disconnect());
    const input = () => ({ recipientId: recipient, sportId, matchId, ratings: [{ skillId, rating: 4, comment: 'Stable platform' }], overallComment: 'Good passing', guestName: 'Nickname' });
    async function guest(ai = false, actor?: string) { const invite = await s.invite(recipient, recipient, sportId, matchId); const page = await s.invitation(invite.token, actor); return s.submitGuest({ ...input(), token: invite.token, asGuest: true, guestNoticeToken: page.guestSubmissionNotice!.authorizationToken, guestSubmissionAction: ai ? 'SUBMIT_WITH_AI_COACHING' : 'SUBMIT_FEEDBACK' }, actor); }
    async function sql(id: string) { const [r] = await db.$queryRaw<any[]> `SELECT feedback_analysis_eligible(f) AS ai,feedback_private_analytics_eligible(f) AS numeric FROM "Feedback" f WHERE id=${id}::uuid`; return r; }
    it('routine guest submission supports private numerical charts but never authorizes AI or verified internal ratings', async () => { const f = await guest(); expect(f.reviewerId).toBeNull(); expect(f.approvedAt).toBeNull(); expect(f.privateCoachingAllowed).toBe(false); expect((await sql(f.id))).toEqual({ ai: false, numeric: true }); expect(await db.feedback.count({ where: { id: f.id, ...privateAnalyticsWhere(db, recipient) } })).toBe(1); expect(await db.internalRatingContribution.count({ where: { feedbackId: f.id } })).toBe(0); });
    it('explicit guest AI additionally needs current recipient permission', async () => { const f = await guest(true); expect((await policy.canAnalyzeFeedback(f)).eligible).toBe(false); await settings.update(recipient, { allowAiAnalysisOfReceivedFeedback: true }); expect((await policy.canAnalyzeFeedback(f)).eligible).toBe(true); expect((await sql(f.id)).ai).toBe(true); await settings.update(recipient, { allowAiAnalysisOfReceivedFeedback: false }); expect((await policy.canAnalyzeFeedback(f)).eligible).toBe(false); });
    it('delegated guest submissions cannot grant AI or comment sharing and ignore forged legacy grants', async () => { const invite = await s.invite(recipient, recipient, sportId, matchId); const page = await s.invitation(invite.token, recipient); const f = await s.submitGuest({ ...input(), token: invite.token, privateAnalyticsAllowed: true, privateCoachingAllowed: true, authorCommentSharingAllowed: true, privacyNoticeVersion: 'feedback-privacy-v1', guestNoticeToken: page.guestSubmissionNotice!.authorizationToken }, recipient); expect((f.guestSubmissionAuthorization as any).method).toBe('DELEGATED_GUEST'); expect(guestPurpose(f.guestSubmissionAuthorization, 'MATCH_COMMENTS')).toBe(false); expect(await sql(f.id)).toEqual({ ai: false, numeric: false }); await expect(s.submitGuest({ ...input(), token: invite.token, guestNoticeToken: page.guestSubmissionNotice!.authorizationToken, guestSubmissionAction: 'SUBMIT_WITH_AI_COACHING' }, recipient)).rejects.toThrow(); });
    it('new guests cannot bypass missing disclosure by forging old permission flags', async () => { const invite = await s.invite(recipient, recipient, sportId, matchId); const f = await s.submitGuest({ ...input(), token: invite.token, privateAnalyticsAllowed: true, privateCoachingAllowed: true, privacyNoticeVersion: 'feedback-privacy-v1' }); expect(await sql(f.id)).toEqual({ ai: false, numeric: false }); expect(f.privateCoachingAllowed).toBe(false); });
    it('guest comments require recipient approval, live setting and authorized match access', async () => { const f = await guest(); await settings.update(recipient, { showApprovedFeedback: true }); expect(await policy.canDisplayFeedbackToViewer(f, viewer, matchId)).toBe(false); await expect(s.approveGuestSharing(viewer, f.id)).rejects.toThrow(); const shared = await s.approveGuestSharing(recipient, f.id); expect(shared.approvedAt).toBeNull(); expect(await policy.canDisplayFeedbackToViewer(shared, viewer, matchId)).toBe(true); expect(await policy.canDisplayFeedbackToViewer(shared, author, matchId)).toBe(false); const page = await new FeedbackPublicPrivacyResolver(db as never, new ClerkUserService(db as never)).matchFeedbackComments({ id: viewer } as never, matchId); expect(page.items[0]).toMatchObject({ id: f.id, guestDisplayName: 'Nickname' }); expect(page.items[0]).not.toHaveProperty('guestSubmissionAuthorization'); await settings.update(recipient, { showApprovedFeedback: false }); expect(await policy.canDisplayFeedbackToViewer(shared, viewer, matchId)).toBe(false); });
    it('guest receipt revokes optional purposes, sharing and queued AI without deleting original feedback', async () => { await settings.update(recipient, { allowAiAnalysisOfReceivedFeedback: true, showApprovedFeedback: true }); const f = await guest(true); await s.approveGuestSharing(recipient, f.id); expect((await sql(f.id)).ai).toBe(true); await new FeedbackPrivacyService(db as never, jwt).withdrawGuest(f.privacyWithdrawalToken!); const original = await db.feedback.findUniqueOrThrow({ where: { id: f.id } }); expect(original.overallComment).toBe('Good passing'); expect(await sql(f.id)).toEqual({ ai: false, numeric: false }); expect(original.recipientSharingAuthorizedAt).toBeNull(); });
    it('registered submissions use account preferences, never a forged per-review AI grant', async () => { const f = await s.submit(author, { ...input(), privateCoachingAllowed: true, privacyNoticeVersion: 'feedback-privacy-v1' }); expect(f.reviewerId).toBe(author); expect(f.guestName).toBeNull(); expect(f.guestSubmissionAuthorization).toBeNull(); expect(f.privateCoachingAllowed).toBe(false); await settings.update(author, { allowAiAnalysisOfWrittenFeedback: true }); const f2 = await s.submit(author, { ...input(), matchId: undefined, privateCoachingAllowed: false }); expect(f2.privateCoachingAllowed).toBe(true); expect((await policy.canAnalyzeFeedback(f2)).eligible).toBe(false); });
    it('assignment by another person remains pending and ignores guest authorization', async () => { const invite = await s.invite(recipient, recipient, sportId, matchId); const page = await s.invitation(invite.token); const f = await s.submitGuest({ ...input(), token: invite.token, assignedReviewerId: author, guestNoticeToken: page.guestSubmissionNotice!.authorizationToken, guestSubmissionAction: 'SUBMIT_WITH_AI_COACHING' }); expect(f.status).toBe('PENDING'); expect(f.reviewerId).toBe(author); expect(f.guestName).toBeNull(); expect(f.guestSubmissionAuthorization).toBeNull(); expect((await sql(f.id)).ai).toBe(false); });
    it('historical guests keep narrow original grants but acquire no new sharing authorization', async () => { await settings.update(recipient, { allowAiAnalysisOfReceivedFeedback: true, showApprovedFeedback: true }); const f = await db.feedback.create({ data: { recipientId: recipient, sportId, matchId, submittedAt: new Date(), guestName: 'Historical guest', status: 'PUBLISHED', privateAnalyticsAllowed: true, privateAnalyticsConsentAt: new Date(), privateCoachingAllowed: true, privateCoachingConsentAt: new Date(), privacyNoticeVersion: 'feedback-privacy-v1' } }); expect((await sql(f.id)).ai).toBe(true); expect(await s.guestSharingAvailable(recipient, f.id)).toBe(false); });
    it.each([false, true])('preserves per-review scope and safe retries for individual multi-match submissions, delegated=%s', async (delegated) => {
        const second = (await db.match.create({ data: { createdById: recipient, sportId, status: 'COMPLETED', participants: { create: { userId: recipient, status: 'ACCEPTED' } } } })).id;
        const link = await s.invite(recipient, recipient, sportId, undefined, undefined, [matchId, second], FeedbackReviewMode.INDIVIDUAL_MATCHES);
        const actor = delegated ? recipient : undefined;
        const page = await s.invitation(link.token, actor);
        const request = { token: link.token, submissionId: randomUUID(), asGuest: true, guestName: 'Multi guest', guestNoticeToken: page.guestSubmissionNotice!.authorizationToken, guestSubmissionAction: delegated ? 'SUBMIT_FEEDBACK' : 'SUBMIT_WITH_AI_COACHING', reviews: [matchId, second].map(id => ({ matchId: id, ratings: [{ skillId, rating: 4 }] })) };
        const rows = await s.submitRequest(request, actor), retry = await s.submitRequest(request, actor);
        expect(rows).toHaveLength(2);
        expect(retry.map(f => f.id)).toEqual(rows.map(f => f.id));
        for (const f of rows) {
            expect(guestPurpose(f.guestSubmissionAuthorization, 'EXTERNAL_AI_COACHING')).toBe(!delegated);
            expect((f.guestSubmissionAuthorization as any).method).toBe(delegated ? 'DELEGATED_GUEST' : 'DIRECT_GUEST_FORM');
        }
        await expect(s.submitRequest({ ...request, guestName: 'Changed' }, actor)).rejects.toThrow('already used');
    });
    it('moderation and deletion override previously authorized guest sharing and AI', async () => {
        await settings.update(recipient, { allowAiAnalysisOfReceivedFeedback: true, showApprovedFeedback: true });
        const f = await guest(true);
        let shared = await s.approveGuestSharing(recipient, f.id);
        await db.feedbackAnalysisJob.update({ where: { feedbackId: f.id }, data: { moderation: 'BLOCK' } });
        const blocked = await db.feedback.findUniqueOrThrow({ where: { id: f.id }, include: { analysisJob: true } });
        expect((await policy.canAnalyzeFeedback(blocked)).eligible).toBe(false);
        expect(await policy.canDisplayFeedbackToViewer(blocked, viewer, matchId)).toBe(false);
        shared = await db.feedback.update({ where: { id: f.id }, data: { status: 'DELETED' } });
        expect((await sql(f.id)).ai).toBe(false);
        expect(await policy.canDisplayFeedbackToViewer(shared, viewer, matchId)).toBe(false);
    });
});
