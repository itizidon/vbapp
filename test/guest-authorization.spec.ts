import { JwtService } from '@nestjs/jwt';
import { FeedbackService } from '../src/feedback/feedback.service';
import { guestPurpose, GUEST_NOTICE_VERSION, GUEST_TERMS_VERSION } from '../src/feedback/guest-authorization';
import { createHash, randomUUID } from 'crypto';
describe('guest disclosure authorization', () => {
    const jwt = new JwtService({ secret: 'guest-notice-unit-only' });
    const s = new FeedbackService({} as never, jwt);
    const token = 'invitation';
    const scope = createHash('sha256').update(token).digest('hex');
    const notice = (extra: any = {}) => jwt.sign({ kind: 'guest-submission-notice', noticeId: randomUUID(), noticeVersion: GUEST_NOTICE_VERSION, termsVersion: GUEST_TERMS_VERSION, servedAt: new Date(Date.now() - 1000).toISOString(), scope, actorId: null, ...extra }, extra.exp ? {} : { expiresIn: 1800 });
    it('routine submission acknowledges scoped terms without granting AI', async () => {
        const a = await s.guestAuthorization({ guestNoticeToken: notice(), guestSubmissionAction: 'SUBMIT_FEEDBACK' }, undefined, token);
        expect(guestPurpose(a, 'PRIVATE_ANALYTICS')).toBe(true);
        expect(guestPurpose(a, 'MATCH_COMMENTS')).toBe(true);
        expect(guestPurpose(a, 'EXTERNAL_AI_COACHING')).toBe(false);
        expect(a.adultAttested).toBe(false);
    });
    it('separate explicit action records optional AI and self-declared adult provenance', async () => {
        const a = await s.guestAuthorization({ guestNoticeToken: notice(), guestSubmissionAction: 'SUBMIT_WITH_AI_COACHING' }, undefined, token);
        expect(guestPurpose(a, 'EXTERNAL_AI_COACHING')).toBe(true);
        expect(a.aiAuthorizedAt).toEqual(a.acknowledgedAt);
    });
    it('signed-in preparer never records guest acceptance, even with a valid actor-bound notice', async () => {
        const a = await s.guestAuthorization({ guestNoticeToken: notice({ actorId: 'user_preparer' }), guestSubmissionAction: 'SUBMIT_FEEDBACK' }, 'user_preparer', token);
        expect(a.method).toBe('DELEGATED_GUEST');
        expect(a.acknowledgedAt).toBeNull();
        expect(a.purposes).toEqual(['STORAGE']);
        await expect(s.guestAuthorization({ guestNoticeToken: notice({ actorId: 'user_preparer' }), guestSubmissionAction: 'SUBMIT_WITH_AI_COACHING' }, 'user_preparer', token)).rejects.toThrow('signed out');
    });
    it.each(['missing', 'tampered', 'expired', 'scope', 'actor', 'version'])('rejects optional AI with %s context but permits private routine feedback', async (kind) => {
        const proof = kind === 'missing' ? undefined : kind === 'tampered' ? notice() + 'x' : kind === 'expired' ? notice({ exp: 1 }) : kind === 'scope' ? notice({ scope: 'other' }) : kind === 'actor' ? notice({ actorId: 'user_other' }) : notice({ noticeVersion: 'old' });
        await expect(s.guestAuthorization({ guestNoticeToken: proof, guestSubmissionAction: 'SUBMIT_WITH_AI_COACHING' }, undefined, token)).rejects.toThrow();
        const a = await s.guestAuthorization({ guestNoticeToken: proof, guestSubmissionAction: 'SUBMIT_FEEDBACK' }, undefined, token);
        expect(a.method).toBe('UNVERIFIED_LEGACY_FORM');
        expect(a.purposes).toEqual(['STORAGE']);
    });
    it('fails closed on malformed stored JSON and unknown submission actions', async () => {
        expect(guestPurpose({ method: 'DIRECT_GUEST_FORM', purposes: ['EXTERNAL_AI_COACHING'] }, 'EXTERNAL_AI_COACHING')).toBe(false);
        await expect(s.guestAuthorization({ guestSubmissionAction: 'consentGiven' }, undefined, token)).rejects.toThrow();
    });
});
