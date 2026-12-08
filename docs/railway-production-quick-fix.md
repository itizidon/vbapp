# Simple Railway production migration setup

The migration runner now needs only **DATABASE_URL**. No migration IDs, expected names/hosts, backup reference or skip variable is required. Keep the normal app variables (Clerk keys, NODE_ENV, APP_ENV, etc.). No production migration/deployment has been executed from this workspace.

## Settings on the production backend

| Setting | Value |
| --- | --- |
| Root Directory | Backend repository root containing `package.json` and `prisma/` |
| Config File Path | `railway.backend.json`, if supported |
| Dockerfile | `docker/backend.Dockerfile` |
| Custom Build Command | Empty |
| Pre-deploy Command | `node scripts/migrations/runner.cjs deploy --execute` |
| Start Command | `node scripts/migrations/start-backend.cjs` |

Reference your actual production PostgreSQL service in backend Variables:

```dotenv
DATABASE_URL=${{Postgres.DATABASE_URL}}
```

Replace Postgres with that service's actual name. If Railway does not use the config file, set the commands above in the UI and set `RAILWAY_DOCKERFILE_PATH=docker/backend.Dockerfile` to choose the image. Do not change frontend or PostgreSQL service commands.

After pushing this update, select the new commit/settings and manually approve deployment. Removing variables on the old image before replacing it will not fix the old runner. On the updated image, remove these obsolete variables (leftover values are ignored):

- `MIGRATION_DATABASE_SERVICE_ID`
- All `MIGRATION_EXPECTED_*` variables
- `MIGRATION_BACKUP_REFERENCE`
- `MIGRATION_SKIP_BACKUP`
- `MIGRATION_TEST_LOCAL`, if present

Do not remove other application variables.

## Preview and verify

Inside the new migration-capable image, these are the exact commands:

```sh
node scripts/migrations/runner.cjs plan
node scripts/migrations/runner.cjs deploy --execute
node scripts/migrations/runner.cjs verify
```

Run the read-only preview first if you want to inspect the pending list. Migration execution happens only when you run deploy --execute or approve the backend deployment that invokes it in pre-deploy. If the old image lacks Node, an optional private one-time service using `docker/migrations.Dockerfile` defaults to the read-only plan and needs the same database reference.

Expected logs after migration:

```text
applied: 27
pending: []
invalidParticipantStates: 0
prismaReads: passed
sourceDataPreserved: true
Database schema verified. Starting the BVBTips backend.
```

Migration failures stop deployment. Startup remains blocked until schema verification succeeds. The runner keeps migration history/checksum checks, source-preservation checks and Prisma advisory locking; it never resets, seeds or manually marks migrations applied. Existing long commands with `--confirm-database railway` remain compatible when the confirmation matches DATABASE_URL, but the simplified command does not require it.

You chose to omit the backup step. No backup is created or claimed by this setup. Pausing writes during migration avoids false fingerprint mismatches caused by concurrent legitimate changes. Review the correct DATABASE_URL service reference because it is now the sole connection authority.

See the [SQL review, preservation checks and local tests](production-migration-deployment.md) for detail. All committed migration SQL remains unchanged.
