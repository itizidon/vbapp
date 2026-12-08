# Production migration deployment: DATABASE_URL only

The migration runner now uses only the existing `DATABASE_URL` to connect. It does not require project/environment/service IDs, expected-host/name variables, backup references or skip-backup variables. The operator chose to proceed without a backup gate. No backup is created or implied by the runner.

The canonical `railway.backend.json` selects `docker/backend.Dockerfile`, runs `node scripts/migrations/runner.cjs deploy --execute` in pre-deploy, and starts `node scripts/migrations/start-backend.cjs`. The alias `railway.backend-migrations.json` is identical. Startup verifies the schema before loading the API; it does not apply migrations itself.

All 27 committed migration files and Prisma CLI/Client 6.19.3 are checked by the image build. No source migration SQL was changed. The original configuration had no pre-deploy step; committing custom-named config files alone did not enable migrations. Select the canonical configuration or its equivalent UI settings in Railway.

## SQL review and risks

| Migration | Changes and existing-data behavior | Operational risks |
| --- | --- | --- |
| `20261205000000_match_participation_invitations` | Creates the participation enum; adds status defaulting to **ACCEPTED**, four nullable invitation fields, two indexes and a CHECK constraint. Historical registered and guest participants remain confirmed. No participant deletion, reassignment or invitation reissue. | ALTER TABLE requires an exclusive lock; CHECK validation and ordinary index construction scan the table and block writes. This SQL has no explicit lock timeout. |
| `20261205010000_account_feedback_privacy` | Adds privacy event audit table/indexes, `authorCommentSharingAllowed=false`, nullable sharing authorization timestamp, and permission functions. Existing feedback statuses, checkbox values, comments and ratings remain unchanged. **Intentionally** skips ineligible AI jobs, invalidates analytical profiles and marks cached AI turns outdated/failed. | Uses a 5-second lock timeout. May update many derived records and conflict with AI workers. Existing Clerk metadata preferences are not rewritten or imported as grants. With no APPLIED audit event, SQL permission defaults deny AI processing until the existing application workflow reconciles an explicit preference update. Do not infer grants to resume jobs. |
| `20261206000000_guest_submission_authorization` | Adds nullable guest JSON authorization; historical records remain NULL. Adds guest-purpose functions, renames the legacy numerical eligibility function, rebinds the eligibility view and adds invalidation triggers. Existing guest names, historical consent, approval state and eligible legacy numerical behavior are preserved. | Uses a 5-second lock timeout; requires prior permission/eligibility functions and view. Existing object names or an earlier partial manual application can cause CREATE/RENAME errors. No historical public-sharing or external AI consent is inferred. |
| `20261207000000_feedback_match_identity` | Locks both feedback association paths; creates canonical claim table/indexes/FK, backfills one reservation per reviewer/recipient/match and adds identity/duplicate guards. Historical duplicates remain stored and editable when identity/scope do not change. Guest identity uses relationship/session provenance, never display name. | Uses a 5-second lock timeout and write-blocking locks on Feedback/FeedbackMatch. Backfill sorts/scans associations. Orphaned match references could fail the new FK. New attempts to reassign match feedback identity or submit duplicate logical reviews are rejected intentionally. |

All four are transactional. They contain no DROP/TRUNCATE/DELETE of source tables or rows. They are **not** raw-SQL replay scripts: let Prisma record successful application and skip them on rerun. Do not edit an already committed/applied migration to add `IF NOT EXISTS` or suppress errors. If any fails, stop, inspect `_prisma_migrations.logs`, and review rollback/schema state before any recovery. The runner never runs `migrate resolve`, `migrate reset`, `db push`, a seed or a Clerk cutover.

## Railway configuration

On the production **backend**, keep `DATABASE_URL` referenced to the production PostgreSQL service, for example `${{Postgres.DATABASE_URL}}` (use its actual service name). Keep existing application variables such as Clerk keys, NODE_ENV and APP_ENV unchanged. Those are application settings, not additional migration requirements.

Remove the obsolete migration-specific variables from Railway: `MIGRATION_DATABASE_SERVICE_ID`, all `MIGRATION_EXPECTED_*` variables, `MIGRATION_BACKUP_REFERENCE`, `MIGRATION_SKIP_BACKUP` and `MIGRATION_TEST_LOCAL`. The new runner never reads them. Removing them before upgrading an old image will leave that old runner unable to operate; approve the new image and settings together. With the new runner, leftover values are ignored.

| Setting | Value |
| --- | --- |
| Root Directory | Backend repository root containing package.json and prisma/ |
| Config File Path | railway.backend.json, if supported |
| Dockerfile | docker/backend.Dockerfile |
| Custom Build Command | Empty; the Dockerfile builds the app |
| Pre-deploy Command | `node scripts/migrations/runner.cjs deploy --execute` |
| Start Command | `node scripts/migrations/start-backend.cjs` |

If config-file selection is unavailable, enter the same commands in Railway UI and select the Dockerfile with `RAILWAY_DOCKERFILE_PATH=docker/backend.Dockerfile`. That is an image-build setting, not a migration safeguard variable. Do not change frontend or video-worker service configuration. The web runtime deliberately includes Prisma CLI; no pnpm is needed in its runtime shell.

## Commands

These commands run inside the newly built backend/migration image, not the PostgreSQL container. The only migration environment setting is `DATABASE_URL`; the runner does not load .env files.

```sh
# Read-only preview: target host/database, applied/pending counts and source fingerprints.
node scripts/migrations/runner.cjs plan

# Apply reviewed pending migrations with Prisma migrate deploy.
node scripts/migrations/runner.cjs deploy --execute

# Read-only verification after migration.
node scripts/migrations/runner.cjs verify

# Optional native Prisma status check.
node node_modules/prisma/build/index.js migrate status --schema prisma/schema.prisma
```

The pre-deploy runner calls `node /app/node_modules/prisma/build/index.js migrate deploy --schema /app/prisma/schema.prisma` and propagates failure as nonzero. Railway blocks the new deployment when pre-deploy fails. The startup guard independently refuses to serve requests if migrations/schema validation fail. See [Railway pre-deploy behavior](https://docs.railway.com/deployments/pre-deploy-command).

Old UI overrides using `deploy --execute --confirm-database railway` still work if the confirmation matches the database name parsed from DATABASE_URL. No expected-name variable is required; the recommended command omits the confirmation entirely.

The runner still checks checksums, rejects failed/incomplete or unsupported migration histories, keeps Prisma advisory locking enabled, verifies the Clerk baseline, and compares source fingerprints before/after. It never seeds, resets, manually alters schema or marks a migration applied. It only supports this reviewed 23-to-27 rollout; future migration files still require review and a manifest/allowlist update.

Pause application writes/workers during the source-fingerprint comparison to avoid treating legitimate concurrent writes as a mismatch. With project-ID cross-checks removed, DATABASE_URL is the sole connection authority: check that Railway references the production PostgreSQL service in the intended environment. Logs expose only host/database/schema, never credentials or source comments.

## One-time preview service (optional)

If the old image cannot run Node/Prisma, use `docker/migrations.Dockerfile` in a private one-time service in the same production environment. Give it only the database reference; disable public networking, restarts and automatic deployments. Its default Start Command is the read-only plan. Review the plan, then explicitly change that job to `node scripts/migrations/runner.cjs deploy --execute` and approve execution. Do not change the live backend Start Command to a preview or migration command. No production action is performed from this workspace.

## Verification

Expected completion: `applied:27`, `pending:[]`, `total:27`, `invalidParticipantStates:0`, `prismaReads:"passed"` and, on deployment, `sourceDataPreserved:true`. The real Client reads match participants and feedback/rating columns; this catches missing schema even if ledger counts were incorrectly recorded. Historical participants remain ACCEPTED. Source snapshots include legacy feedback statuses, names, consent values, ratings, match associations, internal rating history and privacy events; newly added columns are excluded. The bounded-memory aggregate digests are regression detectors, not backup copies. Derived AI jobs/profiles/turns intentionally invalidated by the privacy migration are excluded.

After approved production execution, verify match history, invitations/approvals, historical guest/registered feedback and privacy workflows in the application. Live production success is not inferred from local tests.

## Local tests

```sh
node scripts/migrations/runner.cjs artifacts
node --test test/migration-runner.test.cjs
node node_modules/typescript/bin/tsc --noEmit
TEST_MIGRATION_ADMIN_URL=<localhost-connection-ending-in-/postgres> \
TEST_MIGRATION_PG_CONTAINER=<local-container-if-host-pg_dump-is-older> \
TEST_MIGRATION_DOMAIN_TESTS=1 \
node --test test/migration-runner.integration.cjs
```

The test-only TEST_MIGRATION_* variables are not deployment variables. The fixture enforces localhost, creates its own random migration_runner_ database, bootstraps the historical empty Clerk fixture through its existing backup-gated tool, then applies the four additions using only DATABASE_URL. It verifies preservation, repeatability, startup blocking at 23 and acceptance at 27, then drops only its own disposable database. Existing local, QA and production data are never targeted.

Validated locally after simplification: 14 runner/configuration tests, the real 23-to-27 upgrade using DATABASE_URL alone (including startup gating, source preservation and a no-op rerun), 89 domain integration tests across five suites, and the backend TypeScript check. Production was not connected to or modified.
