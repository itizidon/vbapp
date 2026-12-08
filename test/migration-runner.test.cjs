const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const {
  artifacts,
  APPROVED,
  target,
  validateArgs,
  migrationState,
  assertPreserved,
  main,
} = require("../scripts/migrations/runner.cjs");
const { root } = require("../scripts/migrations/manifest.cjs");
const manifest = artifacts();
const env = {
  DATABASE_URL:
    "postgresql://hidden:hidden@postgres.railway.internal:5432/railway",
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
test("DATABASE_URL alone determines the target and credentials are never logged", () => {
  assert.deepEqual(target(env), {
    host: "postgres.railway.internal",
    port: "5432",
    database: "railway",
    schema: "public",
  });
  assert.ok(!JSON.stringify(target(env)).includes("hidden"));
  assert.throws(() => target({}), /Required variable: DATABASE_URL/);
  assert.throws(() => target({ DATABASE_URL: "invalid" }), /valid PostgreSQL/);
  assert.throws(
    () => target({ DATABASE_URL: "postgresql://localhost/" }),
    /host and database/,
  );
});
test("ordinary PostgreSQL URLs need no Railway IDs or migration variables", () => {
  for (const host of [
    "localhost",
    "tcp.proxy.rlwy.net",
    "postgres.railway.internal",
  ])
    assert.equal(
      target({ DATABASE_URL: `postgresql://x:x@${host}/sports` }).database,
      "sports",
    );
  assert.equal(
    target({
      ...env,
      MIGRATION_EXPECTED_DATABASE_NAME: "obsolete",
      MIGRATION_DATABASE_SERVICE_ID: "obsolete",
    }).database,
    "railway",
  );
});
test("wrong protocols, other schemas and advisory-lock bypasses are rejected", () => {
  assert.throws(
    () => target({ DATABASE_URL: "https://example.com/db" }),
    /PostgreSQL/,
  );
  assert.throws(
    () => target({ ...env, DATABASE_URL: env.DATABASE_URL + "?schema=other" }),
    /public schema/,
  );
  assert.throws(
    () => target({ ...env, PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK: "1" }),
    /locking/,
  );
});
test("deploy requires --execute and optional legacy confirmation matches DATABASE_URL", async () => {
  assert.doesNotThrow(() => validateArgs(["deploy", "--execute"], "railway"));
  assert.doesNotThrow(() =>
    validateArgs(
      ["deploy", "--execute", "--confirm-database", "railway"],
      "railway",
    ),
  );
  assert.throws(
    () =>
      validateArgs(
        ["deploy", "--execute", "--confirm-database", "NAME"],
        "railway",
      ),
    /DATABASE_URL/,
  );
  await assert.rejects(main(["deploy"], env), /deploy --execute/);
  await assert.rejects(
    main(["plan", "--execute"], env),
    /exact documented command/,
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
    "node scripts/migrations/runner.cjs deploy --execute",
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
