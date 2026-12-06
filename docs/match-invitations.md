# Match invitations

Registered players added to a match must accept before it counts as their participation. The match is shared; accepting never copies it. Guests and the rostered creator are confirmed immediately.

## Architecture and migration

`MatchParticipant` is the canonical state for the roster, invitation and confirmation. It now stores `status` (`PENDING`, `ACCEPTED`, `DECLINED`, `CANCELED`), `invitedById`, `respondedAt`, `canceledAt` and `notificationReadAt`. Existing `(matchId, userId)` uniqueness prevents duplicate invitations or associations. New indexes support recipient/status pagination and inviter budgets. Database checks keep guests confirmed and require an inviter for unconfirmed registered participants.

The additive migration `20261205000000_match_participation_invitations` defaults existing participants to `ACCEPTED`. This preserves established history without claiming that historical users explicitly accepted: their inviter and response timestamps remain empty. There is no reset, historical invitation campaign or new PostgreSQL User table. Clerk remains the identity authority.

The existing feedback notification infrastructure derives notifications from actionable database records rather than a Notification table. Match invitations follow that pattern: a participant row projects one `MATCH_INVITATION` notification into the same bell and existing `/approvals` page. Reading it does not accept it or reduce the actionable count. The bell previews three pending invitations and three recent resolved invitations; the page paginates ten per status.

## Lifecycle, authorization and visibility

- Match creation and adding a registered player validate the existing Clerk selection and create a pending invitation using the authenticated creator as inviter. Guests receive no invitation.
- Only the invitee can accept or decline. Repeating the same response is idempotent. A match row lock serializes responses and roster edits, including concurrent accepts and accept/removal races.
- Only the creator can cancel pending invitations or edit the roster. Removing an invited player retains a canceled row so stale Accept actions cannot restore participation. Legacy and guest removals retain existing behavior.
- Declined and canceled invitations are terminal. There is deliberately no resend or expiry feature. Adding an already active participant is idempotent; adding a terminal one is rejected. Unrelated edits never resend invitations.
- Per-inviter transaction locks enforce limits of 50 new invitations per hour and ten per invitee per hour, across matches. Canceled invitations still consume the budget.
- Pending, declined and canceled players are excluded from participant history, public player history and performance statistics. Creators retain their existing match visibility. Public history and guest feedback previews only expose confirmed roster members.
- Pending invitees get an authorized minimal preview: inviter username, date, description, sport, team number and scores. It does not fetch the private roster or feedback. Unrelated users cannot view it.
- Feedback targeting a registered match participant requires accepted participation. Invitation acceptance itself never changes skill ratings or publishes feedback. Existing feedback approval actions remain independent in the same bell.
- Account deletion removes unconfirmed invitee rows, anonymizes confirmed history using existing rules, and cancels outstanding invitations from the deleted inviter.

## GraphQL

All operations use the existing Clerk authentication guard; none accepts a client-supplied acting user ID.

Queries: `myPendingMatchInvitationCount`, `myPendingMatchInvitations(cursor)`, `myMatchInvitations(status, cursor)`, `myMatchInvitationNotifications`, `matchInvitation(invitationId)`, `matchInvitationsForMatch(matchId)` (creator only).

Mutations: `acceptMatchInvitation(invitationId)`, `declineMatchInvitation(invitationId)`, `cancelMatchInvitation(invitationId)`, `markMatchInvitationRead(invitationId)`.

Invitation IDs are participant UUIDs. The match detail route accepts `?invitation=<id>` for the protected minimal preview. Successful responses invalidate match/history/statistics and invitation caches without a new login. Duplicate action taps are disabled while pending; server enforcement remains authoritative.

## Deployment

The migration was applied only to local development during implementation. Existing local match, participant, feedback and internal-rating-event counts were unchanged. QA and production were not modified or deployed.

For an environment already migrated to Clerk, select and verify that environment's database, then run the additive migrations before serving the matching backend/frontend:

```sh
pnpm prisma:generate
pnpm prisma:deploy
pnpm build
```

Use your existing build/start deployment settings; production backend startup remains `pnpm start:prod`. Do not run a reset, cutover or seed to enable invitations. Builds and application startup do not apply this migration automatically. Fresh databases still follow the separately documented Clerk initialization procedure.

## Two-account local check

1. Start the local PostgreSQL container and backend/frontend using the README commands. Use two real Clerk development users, A and B, with onboarding completed, in separate browser profiles or an incognito window.
2. As A, record a match including A, registered player B and guests. B must show a pending invitation badge; guests and A are confirmed. The selection form explains that registered players receive invitations.
3. As B, check My Matches: this new match is absent. Open the existing header bell (counts refresh periodically). It shows A's match invitation. View Match shows only the invitation preview. Mark read leaves Accept and Decline available and the action count unchanged.
4. Accept. The card becomes Accepted, actions disappear, and the shared match appears in B's history with the same match ID. Refresh and verify it persists. A sees B as confirmed. Repeating acceptance cannot create another participant or match.
5. Create a second match and decline as B. It remains visible under Declined on the existing Approvals and invitations page, but absent from B's match history and statistics. A and guests remain on their match.
6. Create another pending invitation; remove B through A's edit form. B sees Canceled after refresh and a stale Accept request fails. Adding B again to that match is rejected instead of resending.
7. Verify existing feedback approval notifications still open and work independently. A pending player cannot be selected as a confirmed feedback recipient for that match.

## Files and verification

Backend implementation: `src/matches/participation.ts`, `invitations.models.ts`, `invitations.service.ts`, `invitations.resolver.ts`, plus the existing matches module/service. History and eligibility changes are in analytics services, feedback service and Clerk deletion handling; GraphQL schema and common participant models expose the status.

Frontend implementation: `src/lib/match-invitations.ts` and invitation card/panel/preview components; existing notification bell, approvals page, match forms, match cards/details and match route are updated. No second notification inbox or dependency was introduced.

Automated coverage includes real PostgreSQL transactions, concurrent acceptance, cancellation races, signed Clerk authentication, authorization failures, independent statuses, rate limits, keyset pagination, preserved historical associations, feedback eligibility, UI actions and cache refresh. Frontend tests use mocked requests; integration tests use a disposable local database and fake Clerk directory, not live user accounts. The final implementation report records command results. Live two-account browser verification remains a manual check.

Final checks for this change:

- `pnpm test:unit`: 38 suites, 301 tests passed.
- `pnpm --dir frontend test`: 34 files, 210 tests passed.
- `pnpm test:integration` with `TEST_DATABASE_URL` pointing to the disposable local test database: 196 passed, one skipped; all 16 enabled suites passed, including ten invitation integration tests.
- Backend Nest production compilation and frontend TypeScript check passed.
- `NEXT_DIST_DIR=.next-profile-fields pnpm --dir frontend exec next build --webpack`: production build passed (isolated ignored build output).
- `git diff --check`: passed.

Integration tests require their disposable historical/Clerk test fixtures and an explicit `TEST_DATABASE_URL`; do not point them at an application or production database. One integration suite remains environment-gated and skipped by the existing test setup.
