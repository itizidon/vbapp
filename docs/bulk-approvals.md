# Inline selection and bulk decisions

Approvals now has separate **Feedback** and **Match Invitations** top-level tabs. Feedback retains Pending / Approved / Rejected history. Pending cards show a left-side, 44px tap target containing a checkbox; the checkbox is outside the feedback disclosure summary. It changes selection only. Opening details changes disclosure only. A combined review remains one selected feedback ID and one approval action covering every associated match.

The current invitation card already exposes its date, inviter, team, score and status without expansion. It now has the same independent inline selection control and keeps its individual actions and View Match link. The dark translucent panels, spaced card boundaries and court photograph remain; an inexpensive SVG layer adds blurred distant player silhouettes without replacing the shared image asset.

Each pending list has Select all on this page, Deselect all, selected count, and the appropriate positive/negative action. No action is performed by a checkbox, Select All, expansion, pagination or switching tabs. Clicking Approve Selected explicitly confirms authorship of the selected reviews; the toolbar explains the rating consequences. Existing per-card review acknowledgement and rejection reason controls remain available for individual decisions. Bulk approval grants no additional privacy permission.

## Selection and pagination

“On this page” means all currently loaded, pending items in that list, never unloaded results. Load More preserves selection of loaded items and does not select newly loaded rows. Changing the status filter or signed-in account clears selection. Refetches prune removed/non-pending IDs before counting or submitting. Feedback and invitation selections are stored independently and persist while switching top-level tabs. Only the active tab's actions are displayed.

A batch is bounded at 100 submitted IDs. The toolbar states this limit; Select All is disabled when more than 100 eligible items are loaded. Individual selection also respects the limit. Successful/already-handled IDs are removed from selection. Failed items that remain pending stay selected for review/retry. Stale rows disappear after refresh. Each request has an immediate client lock in addition to disabled controls; automatic network retries are off. Ambiguous network failures refresh lists and instruct the player to check status before retrying.

## GraphQL and backend

Four Clerk-protected mutations return `[BulkDecisionResult!]!`:

- `bulkApproveFeedback(feedbackIds: [ID!]!)`
- `bulkRejectFeedback(feedbackIds: [ID!]!)`
- `bulkAcceptMatchInvitations(invitationIds: [ID!]!)`
- `bulkDeclineMatchInvitations(invitationIds: [ID!]!)`

Each result contains `id`, `outcome` (`SUCCEEDED`, `ALREADY_PROCESSED`, `FAILED`), `code`, `message`, and optional `status`. Unavailable or unauthorized IDs never disclose their status. Malformed IDs fail individually, duplicate IDs are processed once, and empty/oversized batches are rejected before database work.

The coordinator processes items sequentially in one bounded API request. Each item uses the existing `FeedbackService.decide` or `MatchInvitationsService.respond` transaction, authorization recheck, concurrency control and idempotency behavior. It does not wrap the entire batch in an all-or-nothing transaction: valid records can succeed even if others fail. No new direct SQL updates, approval logic, participant rewriting or rating algorithm are introduced.

Only the designated registered feedback author can decide their eligible pending assigned review. Only the invited player can accept/decline their invitation. Existing completed matching decisions are acknowledged without another mutation; opposite completed decisions report a stale-item failure. Concurrent callers still pass through the original transactional guards, so rating contributions and membership changes are not duplicated. The frontend reports confirmed, already-handled and failed counts and per-item failures, rather than claiming the entire batch succeeded.

After decisions, existing notification, approval, invitation, feedback, match-history, rating, analytics and Coach queries are invalidated. Accepted invitations enter the invited player's confirmed My Matches; declined invitations do not. Other participants retain their original associations. Registered author/recipient privacy and feedback eligibility continue to use the existing services.

## Files and verification

The shared backend coordinator/result type is `src/common/bulk-decisions.ts`; feedback and invitation services/resolvers expose the bulk entry points. The shared UI coordinator/selection hook is `frontend/src/lib/bulk-decisions.ts`; toolbar and cards are in `frontend/src/components/`. No schema migration is required and no production deployment or database operation is performed.

Meaningful tests cover collapsed selection, expansion independence, loaded-page selection, deselection, Load More, filter changes, separate tabs, all four actions, double clicks, partial failures, stale statuses, per-item authorization, verified Clerk sessions, duplicate IDs, concurrency, one rating event per rated skill, combined reviews, notifications, accepted/declined history and preservation of unrelated participants.

`pnpm --dir frontend test:e2e:bulk` runs the component browser harness at six viewport widths in light and dark modes. The harness lives under `frontend/tests/browser-harness`, uses the actual components/styles with mocked identity and GraphQL, and is served only by a dedicated local Vite test server. It is not an app route, does not bypass Clerk middleware, and never writes real feedback. Existing full application authorization is verified separately by the backend integration tests.

Verification: 335 backend unit tests and 235 frontend tests passed; the final affected component suites also passed (27 tests). The bulk, existing feedback approval and match invitation PostgreSQL suites passed together (41 tests), using a disposable localhost database. All 12 browser scenarios passed across six widths/light-dark themes, with four additional mobile/desktop rechecks for keyboard selection, keyboard tab navigation and final labels. Backend and frontend production builds and TypeScript checks passed. No migration, QA/production connection, or deployment was performed.
