# Production migration recovery: 23 to 27 migrations

This is a reviewed plan, **not authorization to execute it**. No production connection, migration, reset, seed or deployment was performed while preparing these changes. The canonical `railway.backend.json` now selects the migration-capable backend Dockerfile, the guarded pre-deploy command, and read-only startup verification. `railway.backend-migrations.json` is an identical compatibility alias. These changes do not change Railway settings or deploy anything from this workspace; explicitly review and approve the rollout. Commit the new runner/images/configuration before expecting Railway to use them. Do not commit `.env` or backup files.


## Explicitly proceeding without a backup

At the operator's explicit request, the runner supports proceeding without a backup. In the Railway service that actually runs the migration (backend pre-deploy or one-time migration job), set:

```dotenv
MIGRATION_SKIP_BACKUP=true
```

Leave `MIGRATION_BACKUP_REFERENCE` unset if no backup exists; do not enter a fictitious reference. Use the same preview, migration and verification commands documented below. Only the exact value `true` bypasses the backup-reference requirement. Target/identity/checksum guards, Prisma advisory locking, source-preservation checks and fail-closed startup remain unchanged. Completion accurately reports `backupReferenceProvided:false` and `backupSkipped:true`. This option neither creates a backup nor supplies a recovery copy. Remove the variable after the one-time rollout; subsequent pre-deploy runs will again require a backup reference unless you explicitly opt out again.

The backup-based path below remains the default. No production migration is executed by adding this documentation or editing local files.

## Findings

All four SQL files are tracked, unchanged from Git HEAD, and included in the 27-entry SHA-256 manifest (`scripts/migrations/manifest.json`). Their introducing commit is `7eb5d08`. The original backend Railway configuration built with `pnpm build`, started with `pnpm start:prod`, and had an **empty pre-deploy command**. The earlier repair supplied only an opt-in configuration, so deploying its commit alone did not enable migrations. The canonical file is now corrected to use `docker/backend.Dockerfile` and the pre-deploy runner. `.dockerignore` excludes neither `prisma/` nor `scripts/migrations/`.

The reported production absence of `MatchParticipant.status` is consistent with the first missing migration. Recorded migration count is not sufficient proof of schema correctness; the runner also checks applied checksums and performs real generated Prisma Client queries after migration. Production itself has not been inspected from this workspace. A shell missing `node` could be a PATH problem or an image problem; the replacement images explicitly provide `/usr/local/bin/node` and avoid requiring pnpm at runtime.

## SQL review and risks

| Migration | Changes and existing-data behavior | Operational risks |
| --- | --- | --- |
| `20261205000000_match_participation_invitations` | Creates the participation enum; adds status defaulting to **ACCEPTED**, four nullable invitation fields, two indexes and a CHECK constraint. Historical registered and guest participants remain confirmed. No participant deletion, reassignment or invitation reissue. | ALTER TABLE requires an exclusive lock; CHECK validation and ordinary index construction scan the table and block writes. This SQL has no explicit lock timeout. |
| `20261205010000_account_feedback_privacy` | Adds privacy event audit table/indexes, `authorCommentSharingAllowed=false`, nullable sharing authorization timestamp, and permission functions. Existing feedback statuses, checkbox values, comments and ratings remain unchanged. **Intentionally** skips ineligible AI jobs, invalidates analytical profiles and marks cached AI turns outdated/failed. | Uses a 5-second lock timeout. May update many derived records and conflict with AI workers. Existing Clerk metadata preferences are not rewritten or imported as grants. With no APPLIED audit event, SQL permission defaults deny AI processing until the existing application workflow reconciles an explicit preference update. Do not infer grants to resume jobs. |
| `20261206000000_guest_submission_authorization` | Adds nullable guest JSON authorization; historical records remain NULL. Adds guest-purpose functions, renames the legacy numerical eligibility function, rebinds the eligibility view and adds invalidation triggers. Existing guest names, historical consent, approval state and eligible legacy numerical behavior are preserved. | Uses a 5-second lock timeout; requires prior permission/eligibility functions and view. Existing object names or an earlier partial manual application can cause CREATE/RENAME errors. No historical public-sharing or external AI consent is inferred. |
| `20261207000000_feedback_match_identity` | Locks both feedback association paths; creates canonical claim table/indexes/FK, backfills one reservation per reviewer/recipient/match and adds identity/duplicate guards. Historical duplicates remain stored and editable when identity/scope do not change. Guest identity uses relationship/session provenance, never display name. | Uses a 5-second lock timeout and write-blocking locks on Feedback/FeedbackMatch. Backfill sorts/scans associations. Orphaned match references could fail the new FK. New attempts to reassign match feedback identity or submit duplicate logical reviews are rejected intentionally. |

All four are transactional. They contain no DROP/TRUNCATE/DELETE of source tables or rows. They are **not** raw-SQL replay scripts: let Prisma record successful application and skip them on rerun. Do not edit an already committed/applied migration to add `IF NOT EXISTS` or suppress errors. If any fails, stop, inspect `_prisma_migrations.logs`, and review rollback/schema state before any recovery. The runner never runs `migrate resolve`, `migrate reset`, `db push`, a seed or a Clerk cutover.

## Before approving production execution

1. Confirm the **production project UUID**, **environment UUID**, and **PostgreSQL service UUID** in Railway. A database called `railway` or a hostname `postgres.railway.internal` alone cannot distinguish QA from production.
2. Confirm the deployed Git commit contains all 27 migrations and the runner/configuration below. Root Directory must be this backend repository root (the directory containing `package.json` and `prisma`), not `frontend` or `docker`.
3. Take a Railway database backup/snapshot (or an independently verified matching-version pg_dump backup) and record its durable reference and restore procedure. A backup in an ephemeral application container is insufficient. By default the runner requires an acknowledgement reference; it cannot establish that a Railway snapshot is restorable.
4. Schedule maintenance. Pause writes from the frontend, backend replicas, scheduled tasks and AI workers for the actual migration and before/after fingerprint checks. The old application can otherwise keep writing while pre-deploy runs. Compare pre/post hashes only while writes are paused.
5. Review the preview: normally `applied:23`, `pending` exactly the four names in the table, `total:27`, expected target IDs/host/name. Failed records, checksum changes, history gaps or a pre-Clerk baseline are blockers. Do not resolve them blindly.
6. Only then authorize execution. Railway must select the canonical file or equivalent UI settings; merely committing a custom-named configuration file does not select it.

## Runner service variables

Create a private, one-time migration service in the **same production project/environment** as the target database. Disable automatic Git deployments, public networking, cron and restart-on-exit. Do not switch the live backend's Start Command to a migration or preview command.

Set these **in Railway**, using the actual database service name instead of `Postgres` if different:

```dotenv
NODE_ENV=production
APP_ENV=production
DATABASE_URL=${{Postgres.DATABASE_URL}}
MIGRATION_DATABASE_SERVICE_ID=${{Postgres.RAILWAY_SERVICE_ID}}
MIGRATION_EXPECTED_PROJECT_ID=<reviewed-production-project-UUID>
MIGRATION_EXPECTED_ENVIRONMENT_ID=<reviewed-production-environment-UUID>
MIGRATION_EXPECTED_DATABASE_SERVICE_ID=<reviewed-production-PostgreSQL-service-UUID>
MIGRATION_EXPECTED_DATABASE_HOST=postgres.railway.internal
MIGRATION_EXPECTED_DATABASE_NAME=railway
RAILWAY_DOCKERFILE_PATH=docker/migrations.Dockerfile
```

Railway supplies `RAILWAY_PROJECT_ID` and `RAILWAY_ENVIRONMENT_ID`; do not override them to satisfy checks. Expected UUIDs must be separately reviewed values, **not self-references**. Host must match the hostname inside that referenced DATABASE_URL; use the actual private hostname if not `postgres.railway.internal`. Never paste credentials into chat or command arguments. The service-ID reference is a configuration cross-check, not a cryptographic database identity: verify that DATABASE_URL and service ID reference the same service in this environment. No public database URL is needed.

No `.env` is loaded by the runner or copied into its image. The image installs the frozen lockfile, Prisma CLI **6.19.3**, matching Client, schema, manifest and all migration files. Its default action is a read-only plan. Node is available on PATH; commands below can also use `/usr/local/bin/node`.

## Exact one-time commands (only after approval)

Service build: Dockerfile `docker/migrations.Dockerfile`, **no custom Build Command**. Set the Root Directory to the backend repository root. Use `railway.migrations-preview.json` as the optional service configuration file, or enter the equivalent settings in Railway UI if config-as-code is unavailable. Restart policy **Never**; one replica; no healthcheck expecting an HTTP server.

1. Preview: use this one-time service Start Command, then approve its deployment:

   ```sh
   node scripts/migrations/runner.cjs plan
   ```

   It prints safe target identifiers, migration counts/pending list and aggregate source fingerprints; it makes no schema/data changes. Do not use it as the backend Start Command.

2. After reviewing the preview and durable backup, add:

   ```dotenv
   MIGRATION_BACKUP_REFERENCE=<approved-backup-or-snapshot-reference>
   ```

   Change **only the migration job's** Start Command to the following and approve that one-time deployment:

   ```sh
   node scripts/migrations/runner.cjs deploy --execute --confirm-database railway
   ```

   The invoked Prisma command is exactly:

   ```sh
   node /app/node_modules/prisma/build/index.js migrate deploy --schema /app/prisma/schema.prisma
   ```

   Use the guarded runner rather than invoking this raw command directly. It rejects all pending migrations except the four reviewed additions, preserves advisory locking, handles already-successful partial progress, checks the source fingerprints, and stops on failure. The Prisma subprocess has a 10-minute timeout. Set the Railway job/pre-deploy timeout with enough room for the pre/post read checks as well. Large tables may require a longer reviewed maintenance window and code timeout adjustment.

3. Verification: use the migration service Start Command (or its image's Railway SSH shell while a container is running):

   ```sh
   node scripts/migrations/runner.cjs verify
   node /app/node_modules/prisma/build/index.js migrate status --schema /app/prisma/schema.prisma
   ```

   Expected: **27 successfully applied migrations**, none pending/failed, zero invalid participant states, successful `match.findMany({include:{participants:true}})`, feedback/rating and privacy/claim reads. On the actual deploy, `sourceDataPreserved:true` compares complete legacy source rows excluding newly added columns, including names, approval statuses, rating records, match associations and existing privacy audit preferences. The check uses bounded-memory row-count plus two numerical digest sums; it is a regression detector, not a replacement for backup validation. Analytical jobs/profiles/turns are deliberately excluded because migration 25 intentionally invalidates them.

4. Restore the backend's ordinary server command and deploy the reviewed application image. Re-enable traffic/workers only after the checks below. Keep the migration service disabled or return it to read-only plan mode with automatic deployments off. Do not leave a recurring deploy job enabled.

## Reliable future backend pre-deploy

After the one-time repair succeeds, select `railway.backend.json` (the compatibility alias `railway.backend-migrations.json` is equivalent), or enter these exact UI settings on the backend:

```dotenv
RAILWAY_DOCKERFILE_PATH=docker/backend.Dockerfile
```

- Build Command: **empty** (the Dockerfile builds the application).
- Pre-deploy Command: `node scripts/migrations/runner.cjs deploy --execute --confirm-database railway`
- Start Command: `node scripts/migrations/start-backend.cjs`
- Configure the same reviewed target guards and a current durable backup reference.

This is the web/API image, not a replacement for `video-worker/Dockerfile`; leave worker-service image configuration unchanged.

The image CMD, Railway Start Command and `pnpm start:prod` all use `node scripts/migrations/start-backend.cjs`. This performs **read-only verification** and refuses to import the API when migrations are missing or the target is wrong. It does not run migrations, seed data, or listen for requests before verification. This protects against an accidentally omitted pre-deploy command; an arbitrary custom Start Command that directly runs `dist/src/main.js` would bypass it and must be removed.

The runtime image includes Node at `/usr/local/bin/node`, Prisma CLI and generated Client 6.19.3, schema and all migrations, and a writable schema-output directory for Nest. It does not require pnpm in the runtime shell. A failed pre-deploy exits nonzero and blocks the replacement app from starting. Railway runs pre-deploy in a separate container with the service variables and private networking; do not rely on a pre-deploy filesystem for backups. See [Railway pre-deploy documentation](https://docs.railway.com/deployments/pre-deploy-command) and [custom Dockerfile settings](https://docs.railway.com/builds/dockerfiles).

This runner intentionally supports **only this reviewed 27-migration rollout**. For future migrations, review their SQL, extend the allowed migration list/count and regenerate/commit the manifest with `node scripts/migrations/manifest.cjs --write`. Do not turn it into a generic destructive bootstrap. Prisma's [migrate deploy reference](https://docs.prisma.io/docs/cli/migrate/deploy) describes the operation used here.

## Production acceptance checks still required after approval

- Confirm older registered and guest participants remain ACCEPTED; existing matches/history/scores still render.
- Invite an authorized test member to a new match; pending notification, accept/decline, ownership and history visibility should work.
- Open old guest and registered reviews; verify names, statuses, ratings and match associations are retained.
- Confirm existing Clerk account privacy settings are unchanged. Test private visibility, reviewer approval, ordinary guest submission and the separate explicit AI action under the existing privacy rules. Never infer permission from a guest display name or NULL historical authorization.
- Confirm existing duplicate feedback remains readable and new duplicate/reassignment attempts are rejected.
- Compare deploy fingerprints and source counts with the preview/backup while writes are paused. Inspect expected derived AI invalidations separately.

Database/client checks cannot prove live authentication, Clerk configuration, frontend behavior or user consent workflows. Those production smoke checks remain pending until approved execution; no production success is claimed now.

## Local verification

```sh
node scripts/migrations/runner.cjs artifacts
node --test test/migration-runner.test.cjs
node node_modules/typescript/bin/tsc -p tsconfig.build.json
# Disposable localhost test only; use your local development PostgreSQL credentials.
TEST_MIGRATION_ADMIN_URL=<localhost-connection-ending-in-/postgres> \
TEST_MIGRATION_PG_CONTAINER=<local-postgres-container-if-host-pg_dump-is-older> \
TEST_MIGRATION_DOMAIN_TESTS=1 \
node --test test/migration-runner.integration.cjs

docker build -f docker/migrations.Dockerfile -t bvbtips-migrations:review .
docker run --rm --network none bvbtips-migrations:review node scripts/migrations/runner.cjs artifacts
docker build -f docker/backend.Dockerfile -t bvbtips-backend:migration-review .
```

The upgrade regression creates its own random `migration_runner_…` database on localhost, builds the historical 23-migration fixture using the existing backup-gated Clerk bootstrap on that **empty test database**, adds legacy fixtures, applies only the four pending migrations through the new runner, and verifies preservation and repeatability. It removes only its own random database in cleanup. It never targets existing local/QA/production records. It requires current compiled backend tools and pg_dump/pg_restore matching the local server (or the local container option).

Verified locally for this change: 14 offline runner/configuration/startup tests; startup blocked at 23 migrations and allowed at 27; a real 23-to-27 PostgreSQL upgrade with legacy registered/guest/combined feedback and unchanged source fingerprints; successful no-op rerun; 89 existing integration tests across five suites (match invitations, feedback approvals, guest privacy, account privacy and historical feedback compatibility); backend TypeScript compilation; and both Docker image builds. These are local results, not production verification.
