# BVBTips backend

NestJS, GraphQL, Prisma and PostgreSQL application-domain storage, with Clerk as the only account, session and current player-profile authority. PostgreSQL has no User table or copied player directory.

Production still at 23 migrations? Follow [the exact Railway recovery settings](docs/railway-production-quick-fix.md). The canonical backend configuration now selects the migration-capable Dockerfile and pre-deploy runner; migration setup uses only the existing `DATABASE_URL`.

## Run locally

Configure a Clerk development application and both environment files as described in [Clerk setup and migration](docs/clerk-migration.md). Existing installations require an explicitly reviewed, backed-up fresh-start cutover before this release can run. See the [completed local verification report](docs/clerk-verification.md) for this workspace.

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm build
docker compose up -d postgres
# Preview first; see the guide for backup-gated execution.
pnpm clerk:cutover --env-file=.env --dry-run
# After cutover:
pnpm prisma:seed
pnpm start:dev
```

In another terminal, run `cd frontend && npm ci && npm run dev`. Open http://localhost:3001; GraphQL listens at http://localhost:3000/graphql.

Clerk handles email/password, Google, Facebook, verification, password recovery and account deletion. The frontend forwards verified Clerk session tokens to NestJS over the server-side GraphQL proxy; the API checks signature, issuer, authorized party, verified email and live session/account status. No legacy login mutations, account JWTs, password hashes or auth cookies remain. Independent signed capabilities remain solely for narrowly scoped guest feedback followups.

## Data and identity

Matches, feedback, rating ledgers, AI analyses and training activity reference Clerk `user_...` IDs as text. Current self-assessment, age, height, privacy preferences and trusted roles live in Clerk metadata. Immutable self-rating events, reviewer snapshots and calculated internal ratings remain application-domain history. Public labels are batched from Clerk with bounded memory caching; public responses exclude email and private metadata.

`me`, `completePlayerOnboarding`, `updateAccountVisibility` and the existing assessment operations use the verified actor. `setPlayerRole` requires a trusted ADMIN. Guests continue to use opaque, expiring feedback links. Existing ownership and approval restrictions apply to domain operations.

Run `pnpm test:unit`. For database regression checks, explicitly set `TEST_DATABASE_URL` to an isolated database prepared through the cutover CLI, then run `pnpm test:integration`. Tests use a fake Clerk transport with real signed token fixtures and do not create a local identity table. Never point integration tests at application or production data.

## Local sample feedback

`pnpm feedback:seed:demo --email YOUR_EMAIL --create-demo-reviewers` previews 80 sample reviews for an existing local Clerk account. Add `--execute` to create the data; use `--count 100` for a larger set. Complete Beach Volleyball onboarding first. The explicit demo-reviewer option creates two named, passwordless sample accounts with reserved `+clerk_test@example.com` addresses in the configured **development** Clerk instance. Clerk creates these identifiers as verified; no verification email is requested. Alternatively, pass one or more `--reviewer-id user_...` values for existing development accounts with completed onboarding.

The default mix contains 50 reviews about your account (10 guest, 10 direct registered, 10 approved assigned, 10 pending assigned, and 10 rejected assigned) plus 30 reviews assigned to you (10 pending, 10 approved, 10 rejected) about the test players. All reviews have five decimal skill ratings, sample comments and completed practice matches; some combine two games. Guest reviews are unverified published reviews, not reviewer-approved feedback. Sample links are deliberately nonshareable. Registered approvals use the usual reviewer IDs/stamps, and pending items can be approved or rejected through the normal interface.

The command only accepts loopback development databases and `sk_test_` Clerk keys. It cannot target QA or production. Privacy permissions remain off; no external AI/embedding calls or fabricated consent are generated. Published registered samples affect local internal ratings. Sample text and users are labeled clearly. Deterministic IDs make reruns resumable without duplicating records or overwriting approval decisions; keep the same reviewer selection when rerunning. This fixture is separate from `prisma:seed` and is never run during deployment.

## Birth date and height

Onboarding and Account settings now use private birth dates and feet/inches. Age is derived using a UTC calendar; height is stored as whole inches in Clerk. Existing numeric ages remain historical information, with no fabricated birthday. See [profile fields, compatibility and manual Clerk migration](docs/player-profile-fields.md) for the calendar policy, legacy conversion, API changes and production rollout commands. No PostgreSQL user/profile table or schema migration is added.

## Account visibility and player histories

Accounts default to private (Clerk public metadata `bvbtips.isPublic = false`). Apply migrations with `pnpm prisma:deploy` and regenerate the client with `pnpm prisma:generate` before starting the updated backend.

Authenticated users can change their own visibility with `updateAccountVisibility(isPublic: Boolean!)`. Public directory queries `searchPlayers(search: String!, cursor: String)` and `playerProfile(id: ID!)` expose only ID, username, and visibility. Private players remain searchable. `playerMatches(userId: ID!, cursor: String)` returns public players' organized/participated matches, teams, scores, and rosters in pages of 10 plus a lookahead row. It rejects private accounts on every request. Existing `userMatches` and organizer-only mutations retain their permissions; public profiles do not expose feedback or personal account information.

The frontend provides a visibility switch on Account and **Search players** from the landing/matches pages. Public histories are read-only and available without signing in.

Match/feedback arrays now return at most 11 rows (10 results plus lookahead). `userMatches` and `playerMatches` accept optional `playedFrom` (inclusive) and `playedBefore` (exclusive) DateTime filters on `playedAt`, applied before cursor pagination. `receivedFeedback` accepts `matchOnly: Boolean` to filter match/general feedback before pagination. The frontend loads subsequent 10-result pages on scroll and converts its inclusive local date range into these timestamp bounds. No additional database migration is needed for pagination or date filters.

`myAnalytics(from: DateTime, before: DateTime, timeZone: String)` is an authenticated, current-user-only daily analytics endpoint. It returns active backend skill categories, daily win/loss percentages, per-category rating averages/counts, and period totals. Only feedback received by the authenticated user is summarized. Category names and IDs come from Skill records; they are not fixed in the chart. Results use full history and published feedback, with local-calendar daily buckets. The frontend Analytics tab supports 1W, 1M, 3M, YTD, 1Y, and ALL with one selected metric at a time.

## Railway QA build and access

Backend `pnpm build` explicitly generates Prisma Client before Nest compilation. Prisma and `@prisma/client` remain on the existing compatible 6.19.x versions, with the `prisma-client-js` generator and imports from `@prisma/client`. Build dependencies, including Prisma CLI and Nest CLI, must be installed during the build stage. Run `pnpm install --frozen-lockfile`, then `pnpm build`, from the backend directory. The build does not execute migrations or seed data; `pnpm start:prod` verifies the reviewed 27-migration schema and then loads `dist/src/main.js`; local development still uses `pnpm start:dev`. The seed remains separately available through `pnpm prisma:seed` and creates catalog content only.

The current app permits public registration and has deliberately public player-profile and guest-feedback endpoints. `APP_ENV=qa`, CORS, and hidden signup links do not restrict access to approved testers. Protect the entire QA frontend with an identity-aware access gateway (such as Cloudflare Access restricted to tester email addresses), covering `/api/graphql` and `/f/*` as well as pages. Ensure the Railway origin domain cannot bypass this gate. Keep the backend and PostgreSQL private inside Railway; the Next.js server can call the backend over its internal hostname. A QA-only HTTP Basic Auth gateway is an alternative for a small tester group, provided every route and alternate origin is covered.

Use a separate QA database, Clerk instance and guest capability secret, keep `NODE_ENV=production`, and provision `DATABASE_URL` from the PostgreSQL service. Migrations are a separate deployment operation (`pnpm prisma:deploy`) against the intended environment, and are never run by the build command. QA access protection also applies to guest QR/feedback links; recipients must be approved QA testers unless a deliberate exception is configured.


### Initialize a database

The Clerk fresh-start migration intentionally refuses ordinary unreviewed migration deployment. Use the backup-gated cutover procedure in [Clerk migration and operations](docs/clerk-migration.md) for both existing and empty databases. Builds never migrate or reset data. After cutover, `pnpm prisma:seed` upserts the five volleyball categories without creating accounts.

## Internal player ratings V1

The complete internal skill rating system and self-assessment history are implemented separately from feedback averages. See [architecture, formulas, API, migration and backfill instructions](docs/internal-ratings.md). Analytics offers Internal Rating and Self-Assessment history modes alongside Daily Average and Each Feedback. The canonical `railway.backend.json` selects the migration-capable Dockerfile and guarded pre-deploy runner. `start:prod` verifies the database before loading the API; it never applies migrations itself. Migrations use the existing `DATABASE_URL`; no migration-specific environment variables are required. See [production migration deployment](docs/production-migration-deployment.md).

## Assigned feedback approvals

Feedback invitations can optionally designate a registered reviewer. Assigned drafts remain private and Pending until that reviewer approves or rejects them from Account. Approval atomically publishes feedback and integrates with existing internal ratings. See [workflow, GraphQL operations, migration and Railway deployment instructions](docs/feedback-approvals.md).

## Multi-match feedback requests

Feedback links can review selected matches individually or as one combined review. Same-device individual submissions queue every selected match for the assigned giver’s independent approval. See [behavior, compatibility, API, deployment and validation](docs/multi-match-feedback.md). Apply the additive `20261113000000_multi_match_feedback` migration explicitly before deploying the matching backend/frontend; no automatic migration or backfill is added.

## Optional feedback observation processing

Private asynchronous extraction, pgvector observation embeddings, retryable jobs, and profile invalidation are available through a separate worker. See [setup, eligibility, and maintenance](docs/feedback-processing.md). The new migration requires a pgvector-capable PostgreSQL server; provider processing remains disabled unless explicitly configured.

## Deterministic feedback analytical profiles

Step 2 extends the existing cache with consent-gated SQL statistics, trends, reviewer diversity, weakness scoring, and authenticated GraphQL queries. See [rules, rebuild commands, and API examples](docs/player-feedback-analysis.md). Profile rebuilding makes no LLM calls.

Historical AI feedback processing: [preview, backfill and readiness commands](docs/feedback-backfill.md).

Feedback privacy purposes, policy routes, migration and rollout: [privacy operations](docs/feedback-privacy.md).

Approval bell, responsive review cards, history API and deployment: [approval notifications](docs/approval-notifications.md).

Decimal peer feedback (1.0–5.0 in tenths): see [implementation, migration and Railway rollout notes](docs/decimal-feedback-ratings.md). Self assessments remain whole-number ratings.

AI evidence eligibility is separate from verified internal ratings. See [trust classifications, pending-review privacy, backfill and Railway rollout](docs/feedback-ai-eligibility.md).

Backend training library, deterministic drill targeting, and private video infrastructure: see [setup, GraphQL examples, worker contracts and deployment notes](docs/training-backend.md). Video analysis providers are intentionally unconfigured; no CV results are fabricated.

See [coach video uploads and real movement comparison](docs/video-technique-comparison.md) for the CPU worker, private storage, training UI, tests and deployment instructions.

Google/Facebook sign-in, account linking, verified-email onboarding and password recovery setup: [Social authentication](docs/social-auth.md). Provider credentials and rollout steps are required before enabling either provider.

Email verification for new accounts: [flow, local testing, Resend/Cloudflare/Railway setup](docs/email-verification.md).

Registered match players now confirm participation through the existing bell. See [match invitations, deployment and two-account testing](docs/match-invitations.md).

Account-wide Feedback & Privacy switches, disclosure/AI enforcement, audit recovery and rollout: [account feedback privacy](docs/account-feedback-privacy.md).

Production-safe privacy defaults, one-time notice, retained-artifact quarantine and exact manual rollout sequence: [privacy rollout](docs/privacy-rollout.md).

Guest and registered reviewer submission privacy: [workflow and migration notes](docs/guest-reviewer-privacy.md).

Personal match feedback tabs, duplicate prevention, and the read-only historical audit: [Match feedback identity](docs/match-feedback-identity.md).

Analytics tabs, private All Received trends, eligibility and validation: [Analytics redesign](docs/analytics-trends.md).
