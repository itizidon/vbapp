// No dotenv loading. The selected Railway service supplies the target explicitly.
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { spawnSync } = require("node:child_process");
const { inventory, root } = require("./manifest.cjs");
const APPROVED = [
  "20261205000000_match_participation_invitations",
  "20261205010000_account_feedback_privacy",
  "20261206000000_guest_submission_authorization",
  "20261207000000_feedback_match_identity",
];
const SOURCE_TABLES = {
  Match: [],
  MatchTeam: [],
  MatchParticipant: [
    "status",
    "invitedById",
    "respondedAt",
    "canceledAt",
    "notificationReadAt",
  ],
  Feedback: [
    "authorCommentSharingAllowed",
    "recipientSharingAuthorizedAt",
    "guestSubmissionAuthorization",
  ],
  FeedbackRating: [],
  FeedbackMatch: [],
  FeedbackSubmission: [],
  FeedbackLink: [],
  FeedbackRequestMatch: [],
  SelfAssessmentRatingEvent: [],
  PlayerInternalRating: [],
  PlayerInternalRatingEvent: [],
  InternalRatingContribution: [],
  FeedbackReviewerSkillSnapshot: [],
  FeedbackPrivacyEvent: [],
  PrivacyPreferenceEvent: [],
};
function artifacts() {
  const manifest = JSON.parse(
    readFileSync(join(__dirname, "manifest.json"), "utf8"),
  );
  if (
    manifest.prismaVersion !== "6.19.3" ||
    JSON.stringify(inventory()) !== JSON.stringify(manifest.migrations)
  )
    throw Error(
      "Migration files do not match the reviewed manifest. Rebuild from the reviewed Git commit.",
    );
  for (const packageName of ["prisma", "@prisma/client"]) {
    if (
      require(`${packageName}/package.json`).version !== manifest.prismaVersion
    )
      throw Error(`${packageName} must be exactly ${manifest.prismaVersion}`);
  }
  if (
    manifest.migrations.length !== 27 ||
    !APPROVED.every((name) => manifest.migrations.some((m) => m.name === name))
  )
    throw Error(
      "This rollout requires the reviewed 27-migration inventory. Review the runner before adding migrations.",
    );
  return manifest;
}
function target(env) {
  const required = [
    "DATABASE_URL",
    "APP_ENV",
    "RAILWAY_PROJECT_ID",
    "RAILWAY_ENVIRONMENT_ID",
    "MIGRATION_DATABASE_SERVICE_ID",
    "MIGRATION_EXPECTED_PROJECT_ID",
    "MIGRATION_EXPECTED_ENVIRONMENT_ID",
    "MIGRATION_EXPECTED_DATABASE_SERVICE_ID",
    "MIGRATION_EXPECTED_DATABASE_HOST",
    "MIGRATION_EXPECTED_DATABASE_NAME",
  ];
  for (const key of required)
    if (!env[key]?.trim()) throw Error(`Required variable: ${key}`);
  const url = new URL(env.DATABASE_URL);
  if (!["postgres:", "postgresql:"].includes(url.protocol))
    throw Error("PostgreSQL is required");
  if (
    url.searchParams.has("schema") &&
    url.searchParams.get("schema") !== "public"
  )
    throw Error("Only the reviewed public schema is supported");
  const database = decodeURIComponent(url.pathname.slice(1));
  for (const [actual, expected] of [
    ["RAILWAY_PROJECT_ID", "MIGRATION_EXPECTED_PROJECT_ID"],
    ["RAILWAY_ENVIRONMENT_ID", "MIGRATION_EXPECTED_ENVIRONMENT_ID"],
    ["MIGRATION_DATABASE_SERVICE_ID", "MIGRATION_EXPECTED_DATABASE_SERVICE_ID"],
  ]) {
    if (env[actual] !== env[expected])
      throw Error(`Target mismatch: ${actual}`);
  }
  if (
    url.hostname !== env.MIGRATION_EXPECTED_DATABASE_HOST ||
    database !== env.MIGRATION_EXPECTED_DATABASE_NAME
  )
    throw Error("Database host/name do not match the approved target");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const test =
    env.APP_ENV === "test" &&
    env.MIGRATION_TEST_LOCAL === "1" &&
    local &&
    database.startsWith("migration_runner_");
  if (
    !test &&
    (!["production", "qa"].includes(env.APP_ENV) ||
      !url.hostname.endsWith(".railway.internal") ||
      local)
  )
    throw Error(
      "Use the selected Railway private PostgreSQL service, or a guarded disposable local test database",
    );
  if (env.PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK)
    throw Error("Prisma advisory locking must remain enabled");
  return {
    host: url.hostname,
    port: url.port || "5432",
    database,
    schema: "public",
    appEnvironment: env.APP_ENV,
    projectId: env.RAILWAY_PROJECT_ID,
    environmentId: env.RAILWAY_ENVIRONMENT_ID,
    databaseServiceId: env.MIGRATION_DATABASE_SERVICE_ID,
  };
}
function migrationState(manifest, rows) {
  if (rows.some((row) => !row.finished_at && !row.rolled_back_at))
    throw Error(
      "A failed/incomplete migration is recorded. Inspect its logs; no automatic resolve or retry is allowed.",
    );
  const applied = rows.filter((row) => row.finished_at && !row.rolled_back_at);
  const seen = new Set();
  for (const row of applied) {
    const file = manifest.migrations.find((m) => m.name === row.migration_name);
    if (!file || file.sha256 !== row.checksum || seen.has(row.migration_name))
      throw Error(
        "Applied migration history/checksum differs from the reviewed files",
      );
    seen.add(row.migration_name);
  }
  const pending = manifest.migrations
    .filter((m) => !seen.has(m.name))
    .map((m) => m.name);
  if (pending.some((name) => !APPROVED.includes(name)))
    throw Error(
      "Database predates the supported 23-migration Clerk baseline; this runner will not perform an identity cutover",
    );
  const expectedPending = manifest.migrations
    .slice(applied.length)
    .map((m) => m.name);
  if (JSON.stringify(pending) !== JSON.stringify(expectedPending))
    throw Error("Migration history has gaps; inspect before continuing");
  return {
    applied: applied.length,
    pending,
    total: manifest.migrations.length,
  };
}
async function inspect(db, manifest) {
  const [identity] = await db.$queryRawUnsafe(
    `SELECT current_database() AS database, to_regclass('public."User"') IS NOT NULL AS legacy, to_regclass('public."ClerkDeletionJob"') IS NOT NULL AS clerk`,
  );
  if (identity.legacy || !identity.clerk)
    throw Error(
      "The supported Clerk baseline is absent; no identity reset is allowed",
    );
  const rows = await db.$queryRawUnsafe(
    'SELECT migration_name, checksum, finished_at, rolled_back_at FROM public."_prisma_migrations" ORDER BY started_at',
  );
  return { database: identity.database, ...migrationState(manifest, rows) };
}
async function snapshot(db) {
  const output = {};
  // Only constant table names/column names enter SQL. Bounded-memory multiset fingerprints,
  // including complete legacy source rows; no names/comments or credentials are logged.
  for (const [table, ignored] of Object.entries(SOURCE_TABLES)) {
    const [exists] = await db.$queryRawUnsafe(
      "SELECT to_regclass($1) IS NOT NULL AS present",
      `public."${table}"`,
    );
    if (!exists.present) {
      if (table === "PrivacyPreferenceEvent") continue;
      throw Error(`Missing source table: ${table}`);
    }
    const excluded = ignored.map((name) => `'${name}'`).join(",");
    const row = `to_jsonb(t) - ARRAY[${excluded}]::text[]`;
    const [value] = await db.$queryRawUnsafe(
      `SELECT count(*)::text AS count, coalesce(sum(('x'||substr(md5((${row})::text),1,15))::bit(60)::bigint),0)::text AS hash1, coalesce(sum(('x'||substr(md5((${row})::text),16,15))::bit(60)::bigint),0)::text AS hash2 FROM public."${table}" t`,
    );
    output[table] = value;
  }
  return output;
}
async function readSnapshot(db) {
  return db.$transaction((tx) => snapshot(tx), {
    isolationLevel: "RepeatableRead",
    timeout: 120000,
  });
}
function assertPreserved(before, after) {
  for (const table of Object.keys(before)) {
    if (JSON.stringify(before[table]) !== JSON.stringify(after[table]))
      throw Error(
        `Source fingerprint changed: ${table}. Stop and investigate; do not reset or automatically retry.`,
      );
  }
}
async function verify(db, manifest) {
  const state = await inspect(db, manifest);
  if (state.pending.length || state.applied !== 27)
    throw Error("All 27 reviewed migrations must be successfully applied");
  const [invalid] = await db.$queryRawUnsafe(
    `SELECT count(*)::text AS count FROM "MatchParticipant" WHERE status IS NULL OR status::text NOT IN ('PENDING','ACCEPTED','DECLINED','CANCELED') OR ("userId" IS NULL AND (status<>'ACCEPTED' OR "invitedById" IS NOT NULL)) OR (status<>'ACCEPTED' AND ("userId" IS NULL OR "invitedById" IS NULL))`,
  );
  if (invalid.count !== "0")
    throw Error("Invalid participant invitation states exist");
  // Exercise the actual generated client contract, rather than just counting migrations.
  await db.match.findMany({ take: 1, include: { participants: true } });
  await db.feedback.findMany({ take: 1, include: { ratings: true } });
  await db.privacyPreferenceEvent.findMany({ take: 1 });
  await db.feedbackMatchClaim.findMany({ take: 1 });
  const columns = await db.$queryRawUnsafe(
    `SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='Feedback' AND column_name IN ('authorCommentSharingAllowed','recipientSharingAuthorizedAt','guestSubmissionAuthorization')`,
  );
  if (columns.length !== 3)
    throw Error("Expected feedback columns are missing");
  return { ...state, invalidParticipantStates: 0, prismaReads: "passed" };
}
function backupPolicy(env) {
  const backupReferenceProvided = !!env.MIGRATION_BACKUP_REFERENCE?.trim();
  const backupSkipped =
    !backupReferenceProvided && env.MIGRATION_SKIP_BACKUP === "true";
  if (!backupReferenceProvided && !backupSkipped)
    throw Error(
      "Set MIGRATION_BACKUP_REFERENCE, or explicitly set MIGRATION_SKIP_BACKUP=true to proceed without a backup.",
    );
  return { backupReferenceProvided, backupSkipped };
}
async function main(args = process.argv.slice(2), env = process.env) {
  const command = args[0] ?? "artifacts";
  if (!["artifacts", "plan", "deploy", "verify"].includes(command))
    throw Error(
      "Commands: artifacts | plan | deploy --execute --confirm-database NAME | verify",
    );
  const manifest = artifacts();
  if (command === "artifacts") {
    console.log(
      JSON.stringify({
        prismaVersion: manifest.prismaVersion,
        migrations: manifest.migrations.length,
        artifacts: "verified",
      }),
    );
    return;
  }
  const expectedArgs =
    command === "deploy"
      ? [
          "deploy",
          "--execute",
          "--confirm-database",
          env.MIGRATION_EXPECTED_DATABASE_NAME,
        ]
      : [command];
  if (JSON.stringify(args) !== JSON.stringify(expectedArgs))
    throw Error(
      "Use the exact documented command; deployment requires --execute and --confirm-database NAME",
    );
  const destination = target(env);
  const backup = command === "deploy" ? backupPolicy(env) : undefined;
  if (backup?.backupSkipped)
    console.warn(
      "Proceeding without a database backup at the operator's explicit request.",
    );
  const { PrismaClient } = require("@prisma/client");
  const db = new PrismaClient({
    datasources: { db: { url: env.DATABASE_URL } },
  });
  try {
    const state = await inspect(db, manifest);
    if (state.database !== destination.database)
      throw Error("Connected database does not match the approved target");
    console.log(
      JSON.stringify({
        target: destination,
        ...state,
        execute: command === "deploy",
      }),
    );
    if (command === "verify") {
      console.log(JSON.stringify(await verify(db, manifest)));
      return;
    }
    const before = await readSnapshot(db);
    console.log(JSON.stringify({ sourceSnapshot: before }));
    if (command === "plan") return;
    const result = spawnSync(
      process.execPath,
      [
        join(root, "node_modules/prisma/build/index.js"),
        "migrate",
        "deploy",
        "--schema",
        join(root, "prisma/schema.prisma"),
      ],
      { cwd: root, env, stdio: "inherit", timeout: 600000 },
    );
    if (result.error || result.status !== 0)
      throw Error(
        "Prisma migrate deploy failed or timed out. Stop and inspect migration logs; no automatic resolve/retry was attempted.",
      );
    const checks = await verify(db, manifest);
    const after = await readSnapshot(db);
    assertPreserved(before, after);
    console.log(
      JSON.stringify({
        ...checks,
        sourceDataPreserved: true,
        baselineParticipants:
          "unchanged legacy data; new status defaults to ACCEPTED",
        ...backup,
      }),
    );
  } finally {
    await db.$disconnect();
  }
}
if (require.main === module)
  main().catch((error) => {
    console.error(
      error instanceof Error && !error.name.startsWith("Prisma")
        ? error.message
        : "Database inspection failed. Check the selected service and schema; credentials are never logged by this runner.",
    );
    process.exitCode = 1;
  });
module.exports = {
  backupPolicy,
  APPROVED,
  SOURCE_TABLES,
  artifacts,
  target,
  migrationState,
  assertPreserved,
  inspect,
  snapshot,
  verify,
  main,
};
