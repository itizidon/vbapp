# Production still at 23 migrations: exact recovery settings

The previous commit supplied a **separate opt-in** migration configuration. The original `railway.backend.json` still cleared pre-deploy commands. That is corrected in the current working tree. Deploying application code or running `pnpm build` alone does not update PostgreSQL.

No production connection, migration or deployment has been performed here. Before pushing, disable automatic production deployment so that committing these fixes does not execute migrations before your backup review. Commit/review the changes first, then approve the steps below yourself.


## Explicitly proceeding without a backup

At the operator's explicit request, the runner supports proceeding without a backup. In the Railway service that actually runs the migration (backend pre-deploy or one-time migration job), set:

```dotenv
MIGRATION_SKIP_BACKUP=true
```

Leave `MIGRATION_BACKUP_REFERENCE` unset if no backup exists; do not enter a fictitious reference. Use the same preview, migration and verification commands documented below. Only the exact value `true` bypasses the backup-reference requirement. Target/identity/checksum guards, Prisma advisory locking, source-preservation checks and fail-closed startup remain unchanged. Completion accurately reports `backupReferenceProvided:false` and `backupSkipped:true`. This option neither creates a backup nor supplies a recovery copy. Remove the variable after the one-time rollout; subsequent pre-deploy runs will again require a backup reference unless you explicitly opt out again.

The backup-based path below remains the default. No production migration is executed by adding this documentation or editing local files.

## 1. Confirm the selected production service and backup

Use the **backend service**, in its production environment. Check project/environment/database-service UUIDs in Railway; the name `railway` is not enough. Review a durable PostgreSQL backup/snapshot and how you would restore it. Pause application writes and AI workers during the migration and preservation checks.

In backend Variables, add the following. Replace `Postgres` with your database service's actual name, and replace placeholders with separately reviewed production UUIDs. Enter reference expressions in Railway, not in your terminal:

```dotenv
NODE_ENV=production
APP_ENV=production
DATABASE_URL=${{Postgres.DATABASE_URL}}
MIGRATION_DATABASE_SERVICE_ID=${{Postgres.RAILWAY_SERVICE_ID}}
MIGRATION_EXPECTED_PROJECT_ID=<production-project-UUID>
MIGRATION_EXPECTED_ENVIRONMENT_ID=<production-environment-UUID>
MIGRATION_EXPECTED_DATABASE_SERVICE_ID=<production-PostgreSQL-service-UUID>
MIGRATION_EXPECTED_DATABASE_HOST=postgres.railway.internal
MIGRATION_EXPECTED_DATABASE_NAME=railway
MIGRATION_BACKUP_REFERENCE=<reviewed-durable-backup-reference>
RAILWAY_DOCKERFILE_PATH=docker/backend.Dockerfile
```

Use the actual private database hostname if it differs. Do not override Railway's automatically supplied `RAILWAY_PROJECT_ID` or `RAILWAY_ENVIRONMENT_ID`. The runner compares them with your reviewed values. Never paste a database password into chat. No public PostgreSQL URL is needed.

## 2. Preview without changing the live backend's Start Command

If you cannot SSH into a migration-capable image yet, create a private one-time service from the reviewed commit **in the same production environment**. Disable auto-deploy, healthchecks, public networking and restarts. Give it the same target variables above, but set:

```dotenv
RAILWAY_DOCKERFILE_PATH=docker/migrations.Dockerfile
```

Use no custom Build Command and this Start Command, then manually approve the **preview job** deployment:

```sh
node scripts/migrations/runner.cjs plan
```

Alternatively select `railway.migrations-preview.json` as that job's config file. Do not select it on the live backend. An exit-zero completed preview job is expected; it is not an HTTP server.

Review logs: target UUIDs/host/name match production, `applied:23`, `total:27`, `execute:false`, and exactly the four pending December migrations. Stop on a failed migration, checksum mismatch, or wrong target.

## 3. Apply only after approving the preview and backup

On that same one-time job, replace its Start Command with the following and manually approve its execution:

```sh
node scripts/migrations/runner.cjs deploy --execute --confirm-database railway
```

This calls **Prisma 6.19.3 `migrate deploy`** in recorded order. It never resets, seeds, marks migrations applied, or performs a Clerk cutover. It checks source fingerprints before/after and exits nonzero on failure. Do not put `|| true` after it or manually resolve failed migrations as applied.

After success, use the following one-time job command for an independent verification:

```sh
node scripts/migrations/runner.cjs verify
```

If you have a shell in this image, the exact equivalent absolute commands are:

```sh
/usr/local/bin/node /app/scripts/migrations/runner.cjs artifacts
/usr/local/bin/node /app/scripts/migrations/runner.cjs plan
# Run this line only after backup/preview approval:
/usr/local/bin/node /app/scripts/migrations/runner.cjs deploy --execute --confirm-database railway
/usr/local/bin/node /app/scripts/migrations/runner.cjs verify
/usr/local/bin/node /app/node_modules/prisma/build/index.js migrate status --schema /app/prisma/schema.prisma
```

Do not run these commands in the PostgreSQL container or the old backend image. The migration image has Node and Prisma; the database container does not need them. Prefer running each step separately and reviewing its output.

Expected verification: `applied:27`, `pending:[]`, `total:27`, `invalidParticipantStates:0`, and `prismaReads:"passed"`. Deployment also reports `sourceDataPreserved:true`. Prisma status must report the schema is up to date. The verification exercises `match.findMany()` with participants and feedback/rating reads, so a ledger count alone cannot mask missing status/feedback columns. Existing participants default to ACCEPTED.

## 4. Make future backend deployments run migrations first

In **production backend Settings**, select the new commit and set:

| Setting | Required value |
| --- | --- |
| Root Directory | Backend repository root, containing `package.json` and `prisma/` |
| Config File Path | `railway.backend.json` (if supported); otherwise use the equivalent UI settings below |
| Dockerfile | `docker/backend.Dockerfile`, also selected by `RAILWAY_DOCKERFILE_PATH` above |
| Custom Build Command | Empty; Dockerfile runs `pnpm build` |
| Pre-deploy Command | `node scripts/migrations/runner.cjs deploy --execute --confirm-database railway` |
| Start Command | `node scripts/migrations/start-backend.cjs` |

Clear stale overrides that select Railpack/preview commands or directly start `dist/src/main.js`. Before approving deployment, confirm the deployment summary displays the Dockerfile builder and these exact pre-deploy/start commands. Do not simply redeploy an old cached image. Check the deployed Git commit contains the canonical configuration fix and startup guard.

The guarded startup command is **read-only**: it verifies all 27 migrations/schema and then loads the server. If pre-deploy is accidentally skipped, it blocks request serving rather than applying migrations itself. `pnpm start:prod` and the Docker image CMD also use this guard. Keep ordinary web start separate from migration/preview jobs.

Railway runs pre-deploy using the new image, service variables and private networking. A nonzero exit stops the deployment. See [Railway's pre-deploy behavior](https://docs.railway.com/deployments/pre-deploy-command) and [Dockerfile selection](https://docs.railway.com/builds/dockerfiles).

After the database upgrade and backend checks pass, restore traffic and verify match history, invitations, approvals, guest feedback and privacy settings. Disable the one-time migration service or return it to read-only plan mode with auto-deploy disabled.

## Risks and remaining verification

The migrations are unchanged. Source matches, participants, feedback, ratings, historical consent and associations are preserved. They take table/index locks; the privacy migration intentionally invalidates ineligible AI jobs/profiles/cached answers, and the final migration installs duplicate-review and identity constraints. See the [full SQL review and preservation tests](production-migration-deployment.md).

The running Railway image, selected config, production credentials and 27-migration result cannot be verified until you run the approved preview/execution. No production success is claimed by these local changes.
