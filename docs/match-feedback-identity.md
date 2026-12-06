# Personal match feedback and logical review identity

Match details now has separate Received and Given tabs. Each uses an authenticated, server-filtered GraphQL page with its own accurate total and cursor (10 records per page). The default is Received. Cards expand to show skill ratings, comments, date and status, with a View action. Existing authorized match-wide shared comments remain separate. No new editing permissions are introduced.

`myMatchFeedback(matchId, direction, cursor)` derives the player from authentication. Received requires that player to be the recipient and applies the existing approval visibility rules. Given requires the verified reviewer relationship: directly authored reviews, approved delegated reviews, and legacy registered reviews without an approval requirement. Unapproved drafts entered by another person remain in Approvals. Guest display names never establish authorship. Names are resolved through Clerk only after filtering; the query does not expose emails or other account preferences.

## Identity and concurrency

Single-match reviews use `Feedback.matchId`. Combined reviews use one Feedback source with several `FeedbackMatch` associations; individual multi-match submissions use separate sources. A union of both association paths defines the logical scope.

`FeedbackMatchClaim` is a canonical reservation table, not another user or review model. Its primary key is `(reviewerKey, recipientId, matchId)`. Database triggers reserve that key for both association paths, including direct database writes. App validation runs inside the existing rating transaction and returns useful conflict messages; the database remains authoritative under concurrency. A failed combined submission rolls back all sources, associations, ratings and reservations.

All review statuses reserve the identity: pending, published, rejected, hidden and deleted. A feedback retention deletion keeps the reservation, so deletion cannot permit repeated new reviews. `feedbackId` deliberately has no cascading foreign key: a missing retained source produces a conflict with no View link. Deleting the match itself removes its reservations. Logical reviewer/recipient identities cannot be reassigned by ordinary edits. Existing authorized editing and approval retain their existing recalculation and privacy behavior.

New registered identities come only from the authenticated Clerk actor or the existing delegated approval workflow. Assigning another reviewer creates a pending draft, never approval or impersonation. Preparers receive no private source IDs or statuses from duplicate failures. The existence query can examine only the authenticated reviewer's own reservations.

General feedback has no direct or joined match association, creates no reservation, and remains repeatable with independent source records and timestamps. Existing daily rating influence caps, trust weighting, approval requirements and AI/privacy policy continue to apply. Combined feedback keeps its original one-source rating weighting; this migration does not replay ratings.

## Guest limits

A nickname, shared QR link, or reusable invitation nonce does not identify a guest. Multiple unrelated guests using that link remain allowed, including identical display names. Batch submission IDs retain their existing payload-bound retry idempotency.

The existing signed guest handoff identifies an independent review session through its verified source submission. New submissions in that session carry server-derived `reviewSessionId` metadata matching the signed session nonce. Reservations prevent that session from reviewing the same recipient/match twice. Starting the next independent handoff creates a new session. This does not guarantee deduplication across independent anonymous sessions. No fake Clerk accounts are created. Existing disclosure, consent, rate limits and moderation are preserved.

## Selecting available matches

The feedback form checks the signed-in author's own match reservations, marks already reviewed choices, blocks duplicate submission and links to the existing review when accessible. For a combined request it offers an explicit **Deselect already reviewed matches** action. The server accepts only a nonempty subset of the original signed invitation and rejects attempts to broaden it. Batch retries retain their original submission ID and cannot silently change a previously committed payload. Server conflicts remain authoritative if the form becomes stale.

## Historical audit and rollout

Build first, then run the read-only audit against an explicitly selected environment:

```sh
pnpm build
pnpm feedback:duplicates --env-file .env
pnpm feedback:duplicates --env-file .env --player-id user_YOUR_CLERK_ID --batch-size 100
```

The command reports the safe target host/database, duplicate groups, distinct affected source records, excess associations, per-source statuses, sources with FEEDBACK_APPLIED events and eligible rating contributions. It also reports anonymous guest records whose identity cannot be established. No comments are printed; output still contains account/source identifiers and should be kept private. `--batch-size` limits displayed groups, not summary counts. `detailsTruncated` indicates more groups exist.

Remote audits require `--allow-remote --confirm-database DATABASE_NAME`. A production environment additionally requires `--allow-production`. Do not use those flags without authorization; no production audit or deployment was performed during implementation. An inherited DATABASE_URL conflicting with `--env-file` is rejected.

Before rollout, obtain a durable backup, confirm the target, run the audit there, and review the reported status and rating history. Migration `20261207000000_feedback_match_identity` locks both association tables briefly (5-second lock timeout), copies the earliest existing source ID into one reservation for each identity, then installs the enforcement triggers. Historical duplicate records, consent values, comments, match associations, statuses, contributions and rating events remain intact. Existing duplicate data cannot violate the new primary key because only canonical reservations are inserted. Historical noncanonical duplicates remain editable/withdrawable without reassignment.

Apply through the normal reviewed migration deployment, then deploy the matching backend and frontend. The new queries require this migration; do not switch traffic to an unmigrated database. A lock timeout should be investigated and retried through the documented Prisma failed-migration recovery procedure after verifying transaction rollback; do not mark an unapplied migration as applied. Keep older application writers out of service during rollout because they will encounter authoritative database conflicts without the new friendly handling.

The migration intentionally does not delete, merge, hide or recalculate historical duplicate feedback. If an audit finds historical rating influence, review each group with the account owner/operator, select a documented policy, preview the exact contribution changes in an isolated restored database, compare rating/history results and obtain explicit approval for any production remediation. Take a fresh backup and retain source/audit records. Rating events indicate historical application, not proof of the current net effect after later reversals. Remediation is a separate controlled operation; this audit never executes it.

The automated historical fixture includes seven original records across two overlapping groups, all five statuses and a prior rating event. It verifies byte-equivalent Prisma source/rating/association snapshots across migration, repeat deployment, and continued authorized historical metadata edits. The migration was tested in isolated local databases and then applied to local development after a private backup. Checksums verified that all existing feedback, consent, match-association, reviewer snapshot and internal rating records were unchanged. No QA or production migration was run.

### Local audit result (December 6, 2026)

The read-only audit of `localhost:5432/sports` found **1 duplicate group, 2 affected published sources and 1 excess association**. One source has historical FEEDBACK_APPLIED events and an eligible contribution; the audit does not infer its current net effect. Eleven match-associated guest sources lack verifiable stable identity and were not grouped by nickname or shared link. No sources, ratings, consents or application database migrations were changed by the audit. QA and production have not been audited; do not extrapolate these counts to either environment.

The local backup and source checksum manifest are in the ignored `.backups/match-feedback-20261206/` directory. Keep database backups private.

## Validation

The backend unit suite, frontend unit/component suite, authenticated PostgreSQL integration tests and production builds were run. The new migration preservation test uses a fresh `privacy_rollout_` database and verifies a no-op second deploy. The browser component harness exercises Received/Given separation, expandable content, paging, keyboard operation and overflow at 320, 768 and 1440 pixels:

```sh
cd frontend
npm run test:e2e:match-feedback
```

This harness uses test-only mocked responses and is not an application route or authentication bypass. Live paid OpenAI tests remain opt-in and were not run. Legacy fixtures that deliberately reused the same registered author/recipient/match were changed to distinct matches, different authors or general feedback according to each test's purpose; production data was never changed to make a test pass.

Final results: 335 backend unit tests; 260 frontend tests, with the affected 47 form/tab tests rerun after the scope-reset fix; 278 non-live PostgreSQL integration tests passed across the broad run and corrected-fixture reruns; the historical-preservation migration test; and three browser viewport checks. Both production builds, Prisma validation and backend/frontend typechecks passed. The optional paid live OpenAI test was skipped.
