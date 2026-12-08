const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const {
  artifacts,
  backupPolicy,
  APPROVED,
  target,
  migrationState,
  assertPreserved,
  main,
} = require("../scripts/migrations/runner.cjs");
const { root } = require("../scripts/migrations/manifest.cjs");
const manifest = artifacts();
const env = {
  DATABASE_URL:
    "postgresql://hidden:hidden@postgres.railway.internal:5432/railway",
  APP_ENV: "production",
  RAILWAY_PROJECT_ID: "prod-project",
  RAILWAY_ENVIRONMENT_ID: "prod-environment",
  MIGRATION_DATABASE_SERVICE_ID: "prod-postgres",
  MIGRATION_EXPECTED_PROJECT_ID: "prod-project",
  MIGRATION_EXPECTED_ENVIRONMENT_ID: "prod-environment",
  MIGRATION_EXPECTED_DATABASE_SERVICE_ID: "prod-postgres",
  MIGRATION_EXPECTED_DATABASE_HOST: "postgres.railway.internal",
  MIGRATION_EXPECTED_DATABASE_NAME: "railway",
};
function applied(count = 23) {
  return manifest.migrations.slice(0, count).map((m) => ({
    migration_name: m.name,
    checksum: m.sha256,
    finished_at: new Date(),
    rolled_back_at: null,
  }));
}
test("all 27 SQL artifacts match Git HEAD, including the four pending production migrations", () => {
  assert.equal(manifest.migrations.length, 27);
  for (const file of manifest.migrations)
    assert.equal(
      execFileSync(
        "git",
        ["show", `HEAD:prisma/migrations/${file.name}/migration.sql`],
        { cwd: root },
      ).toString(),
      readFileSync(
        join(root, "prisma/migrations", file.name, "migration.sql"),
        "utf8",
      ),
    );
});
test("23-migration baseline yields exactly the four approved migrations in order", () =>
  assert.deepEqual(migrationState(manifest, applied()).pending, APPROVED));
test("already applied and partially applied rollouts resume safely", () => {
  assert.deepEqual(
    migrationState(manifest, applied(25)).pending,
    APPROVED.slice(2),
  );
  assert.equal(migrationState(manifest, applied(27)).pending.length, 0);
});
test("failed migration blocks without running migrate resolve", () =>
  assert.throws(
    () =>
      migrationState(manifest, [
        ...applied(),
        {
          migration_name: APPROVED[0],
          finished_at: null,
          rolled_back_at: null,
        },
      ]),
    /failed\/incomplete/,
  ));
test("checksum drift, unknown records, duplicates and holes are rejected", () => {
  const rows = applied();
  rows[0].checksum = "changed";
  assert.throws(() => migrationState(manifest, rows), /checksum/);
  assert.throws(
    () =>
      migrationState(manifest, [
        ...applied(),
        { ...applied()[0], migration_name: "unknown" },
      ]),
    /checksum/,
  );
  assert.throws(
    () => migrationState(manifest, [...applied(), applied()[0]]),
    /checksum/,
  );
  assert.throws(
    () => migrationState(manifest, [...applied(), applied(25)[24]]),
    /gaps/,
  );
});
test("a database older than the Clerk baseline cannot be upgraded or reset by this runner", () =>
  assert.throws(() => migrationState(manifest, applied(22)), /baseline/));
test("target guard checks project, environment, database service, host and name and prints no credentials", () => {
  const safe = target(env);
  assert.equal(safe.database, "railway");
  assert.ok(!JSON.stringify(safe).includes("hidden"));
  for (const key of [
    "MIGRATION_EXPECTED_PROJECT_ID",
    "MIGRATION_EXPECTED_ENVIRONMENT_ID",
    "MIGRATION_EXPECTED_DATABASE_SERVICE_ID",
    "MIGRATION_EXPECTED_DATABASE_HOST",
    "MIGRATION_EXPECTED_DATABASE_NAME",
  ])
    assert.throws(() => target({ ...env, [key]: "wrong" }));
  for (const key of Object.keys(env))
    assert.throws(() => target({ ...env, [key]: "" }));
});
test("public endpoints, local app databases, other schemas, and advisory-lock bypasses are rejected", () => {
  assert.throws(
    () => target({ ...env, DATABASE_URL: env.DATABASE_URL + "?schema=other" }),
    /public schema/,
  );
  assert.throws(
    () => target({ ...env, PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK: "1" }),
    /locking/,
  );
  for (const host of ["localhost", "tcp.proxy.rlwy.net"])
    assert.throws(
      () =>
        target({
          ...env,
          DATABASE_URL: `postgresql://x:x@${host}/railway`,
          MIGRATION_EXPECTED_DATABASE_HOST: host,
        }),
      /private PostgreSQL/,
    );
});
test("deploy requires explicit exact arguments and backup acknowledgement before connecting", async () => {
  await assert.rejects(main(["deploy"], env), /exact documented command/);
  await assert.rejects(
    main(["deploy", "--execute", "--confirm-database", "railway"], env),
    /BACKUP_REFERENCE/,
  );
  await assert.rejects(
    main(["plan", "--execute"], env),
    /exact documented command/,
  );
});
test("only isolated prefixed local databases can be used for integration tests", () => {
  const local = {
    ...env,
    APP_ENV: "test",
    MIGRATION_TEST_LOCAL: "1",
    MIGRATION_EXPECTED_DATABASE_HOST: "localhost",
    MIGRATION_EXPECTED_DATABASE_NAME: "migration_runner_test",
    DATABASE_URL: "postgresql://test:test@localhost/migration_runner_test",
  };
  assert.equal(target(local).database, "migration_runner_test");
  assert.throws(
    () =>
      target({
        ...local,
        DATABASE_URL: "postgresql://test:test@localhost/sports",
        MIGRATION_EXPECTED_DATABASE_NAME: "sports",
      }),
    /private PostgreSQL/,
  );
});
test("source fingerprint differences stop the rollout without destructive recovery", () => {
  const before = { Feedback: { count: "10", hash1: "11", hash2: "12" } };
  assert.doesNotThrow(() =>
    assertPreserved(before, {
      ...before,
      PrivacyPreferenceEvent: { count: "0" },
    }),
  );
  assert.throws(
    () =>
      assertPreserved(before, {
        Feedback: { count: "9", hash1: "11", hash2: "12" },
      }),
    /Stop and investigate/,
  );
});

test("canonical Railway config selects the migration image, pre-deploy runner and guarded start", () => {
  const config = JSON.parse(
    readFileSync(join(root, "railway.backend.json"), "utf8"),
  );
  const alias = JSON.parse(
    readFileSync(join(root, "railway.backend-migrations.json"), "utf8"),
  );
  assert.deepEqual(config, alias);
  assert.equal(config.build.builder, "DOCKERFILE");
  assert.equal(config.build.dockerfilePath, "docker/backend.Dockerfile");
  assert.deepEqual(config.deploy.preDeployCommand, [
    "node scripts/migrations/runner.cjs deploy --execute --confirm-database railway",
  ]);
  assert.equal(
    config.deploy.startCommand,
    "node scripts/migrations/start-backend.cjs",
  );
  const dockerfile = readFileSync(
    join(root, config.build.dockerfilePath),
    "utf8",
  );
  assert.ok(
    dockerfile.includes('CMD ["node", "scripts/migrations/start-backend.cjs"]'),
  );
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  assert.equal(pkg.scripts["start:prod"], config.deploy.startCommand);
});
test("backend startup verifies before loading any request-serving code", async () => {
  const { startBackend } = require("../scripts/migrations/start-backend.cjs");
  const calls = [];
  await startBackend({
    verify: async () => {
      calls.push("verified");
    },
    serve: () => calls.push("serving"),
  });
  assert.deepEqual(calls, ["verified", "serving"]);
});
test("missing or invalid migrations prevent startup and never trigger migration execution", async () => {
  const { startBackend } = require("../scripts/migrations/start-backend.cjs");
  let started = false;
  await assert.rejects(
    startBackend({
      verify: async () => {
        throw Error("4 pending migrations");
      },
      serve: () => {
        started = true;
      },
    }),
    /pending migrations/,
  );
  assert.equal(started, false);
});

test("backup omission requires the exact explicit opt-in", () => {
  for (const value of [undefined, "", "false", "yes", "1"])
    assert.throws(
      () => backupPolicy({ MIGRATION_SKIP_BACKUP: value }),
      /BACKUP_REFERENCE/,
    );
  assert.deepEqual(backupPolicy({ MIGRATION_SKIP_BACKUP: "true" }), {
    backupReferenceProvided: false,
    backupSkipped: true,
  });
});
test("a real backup reference is reported accurately even when skip is enabled", () => {
  assert.deepEqual(
    backupPolicy({
      MIGRATION_BACKUP_REFERENCE: "reviewed-snapshot",
      MIGRATION_SKIP_BACKUP: "true",
    }),
    {
      backupReferenceProvided: true,
      backupSkipped: false,
    },
  );
});
