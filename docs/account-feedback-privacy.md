# Account Feedback & Privacy

## Existing behavior and what changed

Feedback already had per-review permissions for private numerical analytics, external AI coaching and public aggregates, versioned consent events, guest withdrawal receipts, reviewer approval, moderation, trust classifications, extraction jobs, embeddings and private analytical profiles. Account also had `bvbtips.aiCoachingEnabled`. None of those legacy grants authorizes the four broader account purposes automatically.

Account → Feedback & Privacy now has four independent switches. Current state is authoritative in Clerk **privateMetadata.feedbackPrivacy**, never unsafe metadata or JWT claims:

```json
{
  "version": 1,
  "policyVersion": "1",
  "showApprovedFeedback": false,
  "showPublicSkillRatings": false,
  "allowAiAnalysisOfReceivedFeedback": false,
  "allowAiAnalysisOfWrittenFeedback": false,
  "updatedAt": "<server timestamp>",
  "requestId": "<server or client UUID>"
}
```

Missing, malformed or unknown-version state means all permissions are false. Existing users are not opted in. `bvbtips` roles, birth date, height, assessments, public profile visibility and unrelated metadata are preserved using Clerk's dedicated `updateUserMetadata` endpoint and the existing per-player metadata lock. The old GraphQL account-coaching mutation delegates to the new recipient preference; the old `aiCoachingEnabled` API field is a compatibility projection, not another authority.

## API and UI

Authenticated query `myFeedbackPrivacyPreferences` and partial mutation `updateFeedbackPrivacyPreferences(input)` use verified Clerk identity, strict booleans and an optional UUID request ID. Supplying another user ID or arbitrary metadata is rejected. The UI loads actual backend state, disables conflicting changes, displays loading/save errors, and changes the switch only after the authoritative save succeeds. Reloading reads Clerk again. A cleanup failure after a successful Clerk write is explicitly reported as pending, not successful.

The account section groups Visibility and AI Coaching, links `/privacy`, and explains historical content and withdrawal. It replaces the old account AI checkbox. Approval cards retain review/acknowledgement, Approve and Reject, but remove repeated purpose checkboxes and link account settings instead. Approval does not enable account choices. Legacy per-review controls remain on `/privacy/feedback` for narrower restrictions, explicit pending-AI disclosure and withdrawal; guest receipts are retained. There was no separate bulk approval privacy mechanism to migrate.

New registered submissions and approvals record future private numerical permission and, only when the authenticated author's current account preference permits it, the existing per-review external-processing grant. Deterministic private analytics is distinct from third-party processing. Existing internal rating formulas, trust weighting, approval authorization, submission snapshots and match associations are unchanged.

## Public comments and ratings

Existing original-feedback ID/list queries remain private to their previously authorized recipient/reviewer. They do not become public because of these switches.

The new `matchFeedbackComments(matchId,cursor)` returns a minimized anonymous comment projection to the match creator or accepted participants only. `FeedbackPrivacyPolicyService.canDisplayFeedbackToViewer` requires:

- Published, reviewer-approved, non-rejected feedback and acceptable moderation.
- Explicit `authorCommentSharingAllowed` on that source. This is a new purpose-specific unchecked submission choice for authenticated direct authors; old aggregate permission is not reused as comment permission. Assigned preparations cannot consent on behalf of another author, and guest reviews cannot be represented as registered approvals.
- `recipientSharingAuthorizedAt` recorded for a future eligible approval while the recipient's sharing preference is on.
- The recipient's **current live** sharing preference, source/match association, and current viewer authorization.

Previously private feedback has no author sharing grant or recipient authorization timestamp. Turning sharing on does not expose it. There is intentionally no bulk historical sharing action. Turning off hides all shared comments in scope; turning on again only restores previously authorized content. Editing comment/rating content through the feedback API clears its recipient sharing authorization, preventing edited text from inheriting that disclosure. Author IDs, names, emails, guest names, snapshots and individual ratings are omitted from the shared projection; free text can still identify people, which the submission notice explains. Public history alone does not grant access to private match details/comments.

`publicPlayerSkillRatings(userId,sportId)` returns only aggregate current internal skill ratings when the player's profile is public **and** their current skill-rating switch is on. Both checks are repeated before return. Owner access remains available. Existing private ratings, radar/trend and assessment queries keep their owner checks. The legacy cross-player `averageSkillRating` endpoint now returns its nullable empty result: its old public-aggregate consent does not establish every recipient's new current display authorization. Use the explicit public profile endpoint instead. No rating values or history are modified by visibility settings.

## AI enforcement and revocation

`FeedbackPrivacyPolicyService.canAnalyzeFeedback` requires live fresh Clerk permissions from the recipient and registered author, plus the SQL eligibility function covering source grants, publication or explicit pending-AI disclosure, moderation, sport, trust and rejection. Guest sources still require the existing recorded submission consent; missing account state is never guest consent. External feedback processing is blocked for unknown birth dates and under-18 accounts; this is an eligibility restriction, not an identity/age-verification guarantee.

A deny-only SQL projection from the audit log also gates `feedback_ai_submission_permitted`, and therefore existing extraction/embedding queues and eligible-feedback/observation views. A pending or failed latest preference update cannot authorize SQL work. The projection cannot authorize provider use on its own: fresh Clerk checks apply at external call and retrieval boundaries.

Enforcement covers:

- Historical enqueue and embedding maintenance.
- Extraction before provider calls, including each validation retry, and before publishing results.
- Embedding before provider calls and before committing vectors.
- Profile rebuilding before computation/publication, and private profile cache reads.
- RAG semantic/keyword retrieval and observation-by-ID retrieval.
- Drill recommendation rules that consume cached feedback themes; independent self-assessment, training preferences and completion rules continue without optional AI consent.
- Coach context/history validation, before each model round, and before saving/returning a new answer.

`ensurePlayerCurrent` verifies contributing registered authors, including for mixed summaries without individual citations. A live opt-out inconsistent with the SQL projection creates a deny-only reconciliation event and quarantines affected outputs. A Clerk read failure fails closed for optional processing/disclosure. No session or cross-request TTL cache grants these permissions.

Changing an AI preference synchronously quarantines source artifacts for the corresponding role (received or authored): observations (cascading vectors/jobs), extraction leases/generations, every affected recipient's mixed profile, and saved Coach answer content. Source reviews, numerical ratings, internal-rating history, matches and questions/usage records are retained under existing retention rules. Re-enabling clears old artifacts and does not itself enqueue historical work or grant missing source consent. An operator must preview/run existing maintenance for sources that have all applicable permissions.

A request already transmitted to OpenAI cannot be recalled. Completion checkpoints prevent its newly returned result being published after a detected revocation, and subsequent provider calls are blocked. This is not a claim that a provider erased transmitted data. Existing provider requests disable SDK automatic retries, and Responses use `store:false`; deployment operators must verify actual provider retention/data-sharing agreements. These controls do not authorize separate model training or imply ChatGPT users can see API feedback.

## Audit, partial failures and retention

`PrivacyPreferenceEvent` is a minimal intent/audit history, not a User/profile table. Each requested key records previous/new choice, Clerk ID, request UUID, policy version, source, timestamp and PENDING/APPLIED/FAILED state, without feedback text. Same-user metadata writes serialize across replicas. Reusing a request ID with a different patch is rejected; an applied retry is idempotent.

The service persists a blocking intent **before** writing Clerk. It marks APPLIED only after Clerk confirms the values and required cleanup completes. Clerk failures leave FAILED; a post-Clerk cleanup failure leaves PENDING and returns a recovery error. Retry the change through Account Settings (or replay the same request/patch) to complete cleanup. Newer successfully completed explicit choices supersede older intents for the same key. Current preferences still come from Clerk. Audit deletion follows the existing account-deletion worker; operators must include these events in their data-request and retention procedures. No indefinite-retention or legal-compliance guarantee is made.

## Migration, preview and deployment

Migration `20261205010000_account_feedback_privacy` adds the audit table and two source sharing fields, updates the SQL AI gate, and quarantines legacy AI artifacts/caches. It preserves all accounts, original feedback, match records, skill progression and rating history. It grants no preference and creates no local User table. Quarantining derived artifacts is intentional; they can be rebuilt only after valid choices and existing source permissions. The preceding match-invitation migration is also required if not already deployed.

The migration was applied to local `localhost:5432/sports`; its 100 matches, 300 participants, 80 reviews, 400 ratings and 35 internal-rating events were preserved. No QA/production database or Clerk account was modified during implementation. Do not reset PostgreSQL or Clerk. Preview locally or against a deliberately selected authorized environment:

```sh
pnpm build
pnpm privacy:status --env-file .env
```

The read-only preview works before the migration, reports legacy source-grant counts, audit status when installed and the target without credentials. It never grants consent or calls AI. It uses existing target checks: remote/production reads require explicit `--allow-remote`, applicable `--allow-production`, and `--confirm-database <name>` flags. No settings backfill is needed: absent Clerk metadata is safely false.

Deployment order, performed manually by the operator:

1. Review backups, migration SQL, current privacy notice and actual provider/retention configuration for the selected environment. Stop old extraction/profile workers during the release so old code cannot bypass the new gate.
2. Build the matching backend/frontend and generate Prisma Client. Apply `pnpm prisma:deploy` against the explicitly selected target before the new backend serves traffic.
3. Deploy the matching backend/frontend and restart workers using the new version. Keep old workers stopped. No start-command reset/cutover or automatic paid backfill is introduced.
4. Confirm all four switches are initially off for an account without new metadata. Test two consenting development accounts and a non-consenting account before enabling any eligible processing.
5. Preview existing `feedback:preview` / readiness and profile rebuild commands from the feedback-processing docs after explicit choices. These account controls do not revive missing historical source authorizations.

The `/privacy` notice now describes the four choices, source/recipient authorization, author opt-outs, guest permissions, audit history and transmission limitations. Before public rollout, the operator must review the notice with actual retention/deletion procedures, age policy, privacy contact and external-provider settings; toggles do not establish legal compliance.

## Files and validation

Backend policy, DTOs, resolver, service and read-only CLI are in `src/privacy/`; AuthModule registers the API. Enforcement updates the existing feedback service/privacy resolver, Clerk profile projection/deletion, analytics, processing worker/maintenance/profile builder, analysis service and Coach service/tools. Prisma schema/migration and generated GraphQL schema expose the additions. Frontend changes cover account settings, approval cards, feedback form/notice, shared match comments and public profile ratings.

Tests exercise defaults, partial updates, metadata preservation, failed writes/cleanup, idempotency, strict GraphQL identity/input validation, both-party AI permissions, guest/pending rules, enqueue and in-flight revocation, embeddings, RAG, cache invalidation, historical comment privacy, all non-public statuses, public profile restrictions and ratings-only profile rebuilding. Frontend tests verify the four saved switches, refresh persistence, failed saves and disabled concurrent saves. Final command results are recorded in the implementation report. Live two-user browser verification is a separate manual check; test providers and Clerk directory are mocked.

Final verification results:

- Backend unit suite: **315 passed**, 39 suites.
- Frontend suite: **213 passed**, 35 files. Final retry-control tests also passed separately (3 tests).
- Full PostgreSQL integration suite: **215 passed, one failed, one skipped**. The failure was the existing intermittent embedding-call-count assertion in `feedback-trust.integration.spec.ts`; its isolated rerun passed **all 11 tests**. All 20 new account-privacy integration cases passed, including independent role cleanup, approval after per-source withdrawal, cached drill recommendations and incomplete-audit cache protection. The skipped suite is environment-gated.
- Nest production compilation, backend/frontend TypeScript checks and the frontend Webpack production build passed.
- The additive migration applied successfully on disposable PostgreSQL databases and on guarded local `sports`; protected application record counts were unchanged.
- Read-only `privacy:status` preview was verified locally before migration. It made no grants or provider calls.
- `git diff --check` passed. QA/production deployment and live two-account browser testing were not performed.

The disposable integration catalog marks the shared volleyball skills as not required for self-assessment, matching existing tests that deliberately submit partial assessments. This is test-database setup only; application validation and the real catalog were not relaxed.

## Production rollout follow-up

The current [privacy rollout guide](privacy-rollout.md) supersedes this document's earlier artifact-removal and migration-data-phase descriptions. The unreleased migration now retains AI artifacts/cached content and restricts their use; account changes quarantine affected generations. Physical cleanup is separately previewed and retention-approved through `privacy:cleanup`. A versioned one-time Clerk-backed notice is now implemented. Existing local migration history is not rewritten; review the guide's checksum provenance note before any remote deployment.

## Diagnosing a checked AI switch with coaching denied

The four switches display saved Clerk choices. Optional AI also requires the latest receiving-player SQL permission event to be APPLIED, adult age eligibility, and no unfinished contributing-reviewer privacy update. The rollout can therefore leave all four choices checked while the newly created SQL permission projection is absent. A failed cross-store update can similarly leave the desired value true in Clerk while its audit remains PENDING/FAILED. Previously all these conditions produced the same misleading "disabled in your account privacy settings" error.

`myCoachingPrivacyStatus { code message canReapplySavedChoices }` is an authenticated, current-user-only **read-only** query. It distinguishes DISABLED, AGE_REQUIRED, UNDERAGE, SYNC_REQUIRED, SAVE_INCOMPLETE, REVIEWER_UPDATE_PENDING, READY and UNAVAILABLE. It does not return raw birth dates, feedback text, another reviewer's identity or choices, and never writes consent or starts provider processing. READY means account privacy checks are complete; it is not a claim that an AI model, worker or analytical profile is available.

Account → Feedback & Privacy shows this explanation. When the user's own saved choice lacks a completed permission event, it offers **Apply saved choices**. Only an explicit click submits the four currently displayed booleans through the existing authenticated, idempotent mutation. The existing Clerk verification, artifact quarantine and APPLIED audit workflow still runs. Loading the page or asking for diagnostics never imports historical grants or updates consent automatically. A reviewer privacy failure or age restriction cannot be repaired by the receiving player granting themselves permission over the reviewer's data.

The AI Coach preserves the server's privacy explanation in its profile banner and links to Account Settings. Chat denials now explain the blocked condition instead of calling every denial an opt-out. Server-side authorization/eligibility is unchanged. No Prisma migration or new environment variables are needed; deploy the backend before the updated frontend so the diagnostic query is available. On an older backend, diagnostic failure does not prevent reading or editing the four existing choices.

### Production follow-up

1. Open Account → Feedback & Privacy and read the diagnostic explanation.
2. If Apply saved choices is offered, review the displayed choices and click it to finish the existing permission workflow; toggling everything off/on is unnecessary.
3. For AGE_REQUIRED, update the real birth date under player details. UNDERAGE remains ineligible; checking the box does not bypass the age rule.
4. For an incomplete contributing reviewer's update, that update must finish; the recipient cannot authorize another person's feedback.
5. Once privacy status is READY, retry the AI question. A subsequent profile-pending/config/provider error is a separate processing/readiness issue. Existing AI Coach/extraction workers and provider configuration still apply; no paid worker, backfill or production processing is started by this fix.

All four switches are independently tested ON/OFF through the backend and through frontend mutations. Show approved feedback still requires per-review sharing authorization and match access; it is not retroactive publication. Public skill ratings still require a public account. The received-feedback AI choice permits analysis about the owner; the written-feedback AI choice governs feedback the owner writes for other players. Neither visibility choice grants AI processing, and the owner's written-feedback setting cannot replace another reviewer's permission.

The regression fixture reproduces all four Clerk choices true with zero permission events, proves coaching is denied and diagnostic reads make no writes, then explicitly reapplies the unchanged choices and verifies APPLIED events and restored privacy eligibility. Existing source records and rating calculations are preserved. Production records have not been inspected or changed from this workspace; the live diagnostic identifies which of these conditions applies to the production account.

Verified locally for this fix: 399 backend unit tests, 103 PostgreSQL/domain tests across six suites, 297 frontend tests, and backend/frontend production builds and typechecks. No production data or permissions were changed, and no live AI provider requests were run.
