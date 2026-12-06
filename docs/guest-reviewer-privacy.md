# Guest and registered reviewer privacy

This extends the account privacy rollout in [privacy-rollout.md](privacy-rollout.md). No local User table or guest Clerk identities are introduced. No QA or production migration is executed by this implementation.

## Reviewer identity and form behavior

The selected reviewer controls the form's message. Registered authors use their saved account-wide Feedback & Privacy preferences, fetched by the backend. The settings link appears only for the signed-in selected author. Selecting another member creates a pending assignment; only that member's authenticated approval can verify it. A selected member ID never authenticates that person. Switching to registered clears the guest name and authorization draft, preserving skill answers and comments. Switching to guest clears the selected registered member.

Guest names remain optional, arbitrary, unverified display names. A guest name is neither verified identity nor a guarantee of legal anonymity. No additional email or date of birth is collected. The form has a visible disclosure and links to `/terms` and `/privacy`, without a routine-storage checkbox.

Ordinary **Submit Feedback** does not authorize external AI. A separate **Submit with AI coaching (18+)** action records the guest's explicit scoped request and self-declared adult status, subject to recipient permission, approval/publication, moderation and all existing processing restrictions. It is not identity/age verification. A signed-out browser cannot establish which human is physically using it; provenance records a form action, not verified personal consent or proof the notice was read. Operators must review submission terms, age handling and the lawful basis before public rollout.

The API proxy attaches the device's Clerk token even in shared-device guest mode. Any authenticated submission as a guest is therefore classified **DELEGATED_GUEST** and cannot authorize the guest's optional AI or sharing. The normal review still saves. To use the personal guest AI action, the guest must open a fresh invitation while signed out. The server rejects a fabricated explicit-AI request from an authenticated preparer.

## Server authorization and persistence

`feedbackInvitation` now uses optional authentication and returns a signed, 30-minute-or-link-expiry disclosure challenge, scoped to that invitation and actual session actor. It contains server notice/terms versions, notice ID and served timestamp. It is a disclosure context challenge, not proof of human identity. Existing invitation, revocation, scope, rate limiting and abuse controls remain enforced. A challenge cannot move to a different link/session. Fixed registered assignments receive no guest challenge.

Existing submission mutations accept `guestNoticeToken` and `guestSubmissionAction` (`SUBMIT_FEEDBACK` or `SUBMIT_WITH_AI_COACHING`). These are validated, not accepted as bare consent flags. The signed token is not stored. `Feedback.guestSubmissionAuthorization` stores minimal server-derived provenance:

- `DIRECT_GUEST_FORM`: a valid actor-bound signed-out disclosure submission; routine scopes STORAGE, PRIVATE_ANALYTICS and conditional MATCH_COMMENTS. AI requires the separate explicit action, timestamp and adult attestation.
- `DELEGATED_GUEST`: authenticated preparer; storage only, no fabricated guest acceptance timestamp.
- `UNVERIFIED_LEGACY_FORM`: new submission without a valid challenge; storage only. Ordinary feedback stays usable. AI action fails with refresh/signed-out instructions.

Registered reviews receive no guest provenance. New registered AI source permissions come from trusted author preferences; client private-processing booleans cannot grant or override them. Current recipient and author settings are rechecked centrally at worker/extraction, embedding, retrieval, profile and Coach boundaries. Disabling AI does not block review submission, author approval or internal ratings. Unverified guest feedback does not acquire verified internal-rating eligibility.

Batch submissions preserve the existing submission UUID/payload-hash idempotency. Every review in an individual request receives the same scoped decision; combined feedback remains one record. Ambiguous retries must use the original action, proof and submission ID. The form blocks reviewer changes after a batch submission attempt; refresh only after checking whether it saved. Expired disclosure proof cannot grant a new AI submission; existing successful batch retries return the existing records.

## Comment sharing

Guest submission does not publish comments to other players. The recipient can review eligible guest feedback in Feedback Details and separately **Approve sharing these guest comments**. This requires the recipient's current sharing setting, a valid original MATCH_COMMENTS scope, an associated match, published source and acceptable moderation. The action records a RECIPIENT audit event and sharing timestamp. It does not forge registered reviewer approval, change guest trust or internal ratings.

Read-time policy additionally checks the audit event, original authorization, live recipient preference, moderation, source status and the viewer's creator/accepted-participant match access. Shared output contains comments, recipient display name and unverified guest display name; never the internal authorization JSON. Registered comments retain existing author-disclosure requirements. The four account settings do not authorize public use of comments someone *writes*, so removing the authored-comment checkbox does not invent that missing permission: new registered submissions remain private for match comment sharing; existing explicitly authorized registered records retain their rules.

Guest withdrawal receipts remove the optional purposes and recipient sharing timestamp, audit the withdrawal, refresh queued eligibility, stale analytical profiles and invalidate mixed Coach answers. Source text, numeric ratings and history remain stored. A bearer receipt can withdraw permissions but cannot grant them or read a review. Keep it private.

## Migration and historical safety

`20261206000000_guest_submission_authorization` adds one nullable JSONB column, scoped SQL eligibility and invalidation triggers. It does not rewrite old feedback, statuses, ratings, comments, timestamps, grants, matches or reviewer snapshots. Historical NULL provenance remains NULL. Historical source-specific grants may retain their original narrow AI eligibility with current recipient permissions; no new guest terms, adult attestations or comment-sharing permission are inferred. New delegated/unverified rows cannot exploit legacy booleans as a fallback.

Before rollout, follow the environment verification, backup and approval process in `privacy-rollout.md`. Apply this additive migration before serving new application code. Do not reset databases or rewrite migration history. Production execution is a separate operator action.

## Validation

Tests cover scoped/missing/tampered/expired/session-mismatched challenges; explicit versus routine actions; signed-in delegated guests; forged legacy flags; registered live preferences; pending selected-member approval; receipt withdrawal; guest sharing and match access; preservation of old narrow grants; and form switching, no checkboxes and owner-only settings links. Integration tests use only a disposable local PostgreSQL database and fake Clerk/AI services.

## Exact disclosure

> BVBTips stores your feedback and uses eligible ratings for the player's private feedback history and performance analytics. Your chosen display name and comments may be shown to people with match access only after the receiving player approves sharing and their privacy settings permit it. Optional coaching with OpenAI requires the separate Submit with AI coaching action. Please avoid sensitive personal information. See our Terms and Privacy Policy.

Immediately below this, signed-out guests are told that ordinary submission saves without external AI, and that the separate action authorizes eligible OpenAI processing and confirms age 18+. Signed-in delegated submissions instead receive the explicit no-guest-authorization explanation. Terms and Privacy Policy links stay visible.

## Changed application files

- Form and disclosure: `frontend/src/components/feedback-form.tsx`, `feedback-privacy.tsx`, and the responsive action styles in `frontend/src/app/globals.css`.
- Guest comment approval and display: `frontend/src/components/feedback-pages.tsx`, `shared-feedback-comments.tsx`, `frontend/src/lib/hooks.ts`, `types.ts`.
- Public notices: `frontend/src/app/terms/page.tsx`, `frontend/src/app/privacy/page.tsx`.
- Submission, identity and provenance: `src/feedback/feedback.service.ts`, `feedback.resolver.ts`, `guest-authorization.ts`, `invitation.models.ts`, `request.models.ts`, `src/common/inputs.ts`, `models.ts`, generated `src/schema.gql`.
- Eligibility, withdrawal and visibility: `src/feedback/eligibility.ts`, `private-eligibility.ts`, `privacy.ts`, `src/privacy/policy.ts`, `public.resolver.ts`, and backfill reporting in `src/feedback-processing/maintenance.ts`.
- Persistence: `prisma/schema.prisma` and `prisma/migrations/20261206000000_guest_submission_authorization/migration.sql`.
- New tests: `test/guest-authorization.spec.ts`, `test/integration/guest-reviewer-privacy.integration.spec.ts`. Existing guest form, approval, trust, privacy and migration-preservation fixtures were updated to reflect the new workflow, including nullable-JSON input typing. Browser assertions are in `frontend/tests/e2e/feedback-privacy.spec.ts`.
- This guide and the README link describe deployment ordering and the boundaries that remain private.

These changes preserve the work already present for match invitations and account privacy. They do not reset or replace it. Repeating `prisma migrate deploy` is a no-op once the tracked migration is applied; do not replay the SQL directly or rewrite its migration history.

## Final verification and environment

- Backend unit tests: **332 passed**.
- Frontend component/unit tests: **225 passed**.
- PostgreSQL integration regression: **232 passed**. Two environment-gated tests were skipped in that general run: the historical migration-preservation test was then run separately and **passed**, and the paid live OpenAI test was intentionally not enabled.
- Browser tests: **12 passed**, covering ordinary and explicit-AI guest submission at widths 320, 375, 768, 1024, 1440 and 1920. The action row was adjusted after these checks detected overflow at 320px.
- Backend and frontend production builds, TypeScript checks, Prisma validation and `git diff --check` passed.
- Tests used disposable localhost PostgreSQL databases and mocked Clerk/AI providers. The additive migration was also applied to the independently verified **localhost:5432/sports development database only**, with the original record counts unchanged: 81 feedback records, 405 skill ratings, 101 matches, 302 participants and 35 internal rating events. No seeding, backfill, reset, QA change or production execution was performed.

No implementation work remains for this workflow. Production rollout and live paid-provider verification were intentionally not performed. Before a public rollout, the operator still needs to review legal entity/service terms, applicable US state requirements, minors and self-declared age handling, retention, and external processor arrangements. The guest flow does not verify identity, age, or that a notice was actually read. New registered comments intentionally have no expanded public-sharing grant, because the existing account settings do not contain an authored-comment-publication permission. Historical grants retain their original scope.

## GraphQL API changes

`submitFeedback`, `submitGuestFeedback` and `submitFeedbackRequest` reuse the existing workflow with optional `asGuest`, `guestNoticeToken`, `guestSubmissionAction` and guest-name context. `feedbackInvitation` returns the actor-scoped `guestSubmissionNotice`. The new recipient-only `approveGuestCommentSharing(feedbackId)` mutation is separate from registered reviewer approval. Feedback Details requests the derived `canApproveGuestCommentSharing` availability field; internal authorization JSON is not a GraphQL field. `withdrawGuestFeedbackPrivacy` now revokes new optional scopes as well as legacy grants. `matchFeedbackComments` applies the centralized guest/registered display policy and exposes only an unverified guest display name when appropriate.

The submission form no longer renders the combined private-analytics/AI checkbox or the authored-comment-sharing checkbox. Existing per-review privacy management, category selection and unrelated approval acknowledgement controls remain available. No account preferences are written by submitting or switching reviewer types.


## Existing production feedback compatibility addendum

Compatibility was checked against the repository's historical SQL migrations and current schema, then verified using disposable PostgreSQL databases with realistic old records. This is not an inspection or modification of a live production database. A live deployment's migration status and schema drift still need to be checked in that environment before rollout.

Reviewer type comes from `reviewerId`: NULL is guest; a stored registered reviewer ID is registered. Nicknames such as “Anonymous” or “Guest reviewer” do not establish identity or change reviewer type. No guest records are converted to Clerk users, and no local user directory is introduced.

| Existing source field or permission | Compatibility behavior |
| --- | --- |
| Missing `guestSubmissionAuthorization` (SQL NULL) | Valid historical state. Private feedback and existing internal-rating eligibility do not require new disclosure metadata. |
| `analyticsAllowed`, `evidenceAllowed` | Retained exactly. These flags alone are not expanded into permission for new optional external AI or public comments. |
| `privateAnalyticsAllowed` with original notice and consent timestamp | Retains its original numerical-analytics scope under existing eligibility rules. |
| `privateCoachingAllowed`, both private-purpose timestamps, supported `privacyNoticeVersion` | Can retain historical external-AI eligibility only with publication/approval, moderation and current recipient permission. Registered sources also need current author permission. Missing timestamps or unknown notices fail closed for AI. |
| `publicAnalyticsAllowed`, `publicConsentAt`, `publicConsentVersion` | Aggregate-purpose permission; never reinterpreted as permission to display comment text. |
| Registered authored-comment grant and recipient authorization | Existing source approval, live recipient setting and authorized match access remain required. |
| Historical guest comments without a comment-display grant | Remain private. No guest-comment display grant was found in the inspected older schema/notice lineage. No new terms or sharing permission are inferred. |

No additional migration was necessary for this requirement. The existing nullable-column migration is additive and leaves old guest disclosure metadata NULL. Previously applied migration files were not edited. Idempotency is through Prisma's migration ledger: the preservation test runs `prisma migrate deploy` twice and verifies original source rows remain identical. Do not replay raw migration SQL or mark migrations applied without schema verification.

The migration regression now seeds guest reviews in PUBLISHED, PENDING, REJECTED, HIDDEN and DELETED states in the **old schema before migrating**, with mixed historical checkbox values, consent timestamps, nicknames, comments, decimal skill ratings and match associations. Full source-row and rating snapshots are compared after migration and after a repeated deploy; existing stored internal rating, observations, vectors and caches are also preserved. No approval statuses are rewritten.

Runtime regressions cover private history/detail access, misleading display names, original registered self-approval/rating eligibility, pending-review access restrictions, combined match associations, missing/partial/valid historical grants, recipient opt-out, authenticated GraphQL serialization, unauthorized GraphQL access, and rejection of attempts to request private authorization JSON. Frontend regression cases cover absent optional legacy fields/name and a registered username that looks like a guest label. Guest reviews remain unverified and do not gain internal-rating eligibility merely from their name or a new privacy setting.

All verification for this addendum uses local disposable test data. It does not seed, backfill, reset, delete, migrate or connect to production, QA, or the normal application database.

Addendum verification results: **19 legacy compatibility tests + 12 current guest privacy tests passed**, the expanded historical migration/preservation/repeated-deploy test **passed**, and all **7 feedback-history component tests passed**. TypeScript checking and whitespace validation also passed. No application-source or schema changes were needed after these tests confirmed the existing compatibility paths.
