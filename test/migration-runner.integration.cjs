// Creates and drops only its own random, disposable localhost database.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { PrismaClient } = require("@prisma/client");
const { randomUUID } = require("node:crypto");
const {
  mkdtempSync,
  mkdirSync,
  cpSync,
  symlinkSync,
  rmSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { spawnSync } = require("node:child_process");
const { inventory, root } = require("../scripts/migrations/manifest.cjs");
const {
  snapshot,
  assertPreserved,
} = require("../scripts/migrations/runner.cjs");
const adminUrl = process.env.TEST_MIGRATION_ADMIN_URL;
test(
  "real PostgreSQL upgrade from 23 to 27 preserves legacy rows, then supports invitations/privacy/identity",
  { skip: !adminUrl, timeout: 300000 },
  async () => {
    const parsed = new URL(adminUrl);
    if (
      !["localhost", "127.0.0.1"].includes(parsed.hostname) ||
      parsed.pathname !== "/postgres"
    )
      throw Error("Explicit localhost /postgres admin connection required");
    const name = "migration_runner_" + randomUUID().replaceAll("-", "");
    const url = new URL(parsed);
    url.pathname = "/" + name;
    const admin = new PrismaClient({
      datasources: { db: { url: parsed.href } },
    });
    const db = new PrismaClient({ datasources: { db: { url: url.href } } });
    const directory = mkdtempSync(join(tmpdir(), "bvbtips-migration-runner-"));
    let created = false;
    const env = {
      ...process.env,
      DATABASE_URL: url.href,
      NODE_ENV: "test",
      APP_ENV: "test",
      MIGRATION_TEST_LOCAL: "1",
      RAILWAY_PROJECT_ID: "test",
      RAILWAY_ENVIRONMENT_ID: "test",
      MIGRATION_DATABASE_SERVICE_ID: "test",
      MIGRATION_EXPECTED_PROJECT_ID: "test",
      MIGRATION_EXPECTED_ENVIRONMENT_ID: "test",
      MIGRATION_EXPECTED_DATABASE_SERVICE_ID: "test",
      MIGRATION_EXPECTED_DATABASE_HOST: parsed.hostname,
      MIGRATION_EXPECTED_DATABASE_NAME: name,
      MIGRATION_BACKUP_REFERENCE: "disposable-local-fixture-no-production-data",
    };
    const run = (script, args, cwd = root) => {
      const result = spawnSync(process.execPath, [script, ...args], {
        cwd,
        env,
        encoding: "utf8",
        timeout: 180000,
      });
      if (result.status !== 0)
        throw Error(
          (result.stdout + result.stderr).replaceAll(
            parsed.password,
            "[redacted]",
          ),
        );
      return result.stdout;
    };
    try {
      await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
      created = true;
      mkdirSync(join(directory, "prisma/migrations"), { recursive: true });
      cpSync(
        join(root, "prisma/schema.prisma"),
        join(directory, "prisma/schema.prisma"),
      );
      cpSync(
        join(root, "prisma/migrations/migration_lock.toml"),
        join(directory, "prisma/migrations/migration_lock.toml"),
      );
      symlinkSync(
        join(root, "node_modules"),
        join(directory, "node_modules"),
        "dir",
      );
      for (const file of inventory().slice(0, 22))
        cpSync(
          join(root, "prisma/migrations", file.name),
          join(directory, "prisma/migrations", file.name),
          { recursive: true },
        );
      run(
        join(root, "node_modules/prisma/build/index.js"),
        ["migrate", "deploy"],
        directory,
      );
      // Bootstrap the empty historical fixture through the existing backup-gated
      // Clerk tool. No permit bypass, reset command or manual schema edit is used.
      const cutover = inventory()[22].name;
      cpSync(
        join(root, "prisma/migrations", cutover),
        join(directory, "prisma/migrations", cutover),
        { recursive: true },
      );
      run(
        join(root, "dist/src/auth/clerk/cutover.js"),
        [
          "--execute",
          "--confirm-database",
          name,
          "--backup-dir",
          join(directory, "backup"),
          ...(process.env.TEST_MIGRATION_PG_CONTAINER
            ? ["--docker-container", process.env.TEST_MIGRATION_PG_CONTAINER]
            : []),
        ],
        directory,
      );
      const sport = await db.sport.create({
        data: { name: "Beach Volleyball", slug: "beach-volleyball" },
      });
      const skill = await db.skill.create({
        data: { sportId: sport.id, name: "Passing", slug: "passing" },
      });
      const games = [randomUUID(), randomUUID()];
      for (const id of games)
        await db.$executeRaw`INSERT INTO "Match"(id,"createdById","sportId",status,"updatedAt") VALUES(${id}::uuid,'user_owner',${sport.id}::uuid,'COMPLETED',CURRENT_TIMESTAMP)`;
      const playerIds = [randomUUID(), randomUUID()];
      await db.$executeRaw`INSERT INTO "MatchParticipant"(id,"matchId","userId","updatedAt") VALUES(${playerIds[0]}::uuid,${games[0]}::uuid,'user_reviewer',CURRENT_TIMESTAMP)`;
      await db.$executeRaw`INSERT INTO "MatchParticipant"(id,"matchId","guestName","updatedAt") VALUES(${playerIds[1]}::uuid,${games[0]}::uuid,'Legacy guest',CURRENT_TIMESTAMP)`;
      const feedback = [randomUUID(), randomUUID(), randomUUID()];
      for (let i = 0; i < feedback.length; i++) {
        await db.$executeRaw`INSERT INTO "Feedback"(id,"recipientId","reviewerId","guestName","sportId","matchId",status,"overallComment","analyticsAllowed","evidenceAllowed","privateAnalyticsAllowed","privateAnalyticsConsentAt","privateCoachingAllowed","privateCoachingConsentAt","privacyNoticeVersion","submittedAt","updatedAt") VALUES(${feedback[i]}::uuid,'user_owner',${i === 2 ? null : "user_reviewer"},${i === 2 ? "Legacy guest" : null},${sport.id}::uuid,${i === 0 ? null : games[0]}::uuid,${i === 1 ? "PENDING" : "PUBLISHED"}::"FeedbackStatus",'Stable platform',true,true,true,CURRENT_TIMESTAMP,true,CURRENT_TIMESTAMP,'feedback-privacy-v1',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`;
        await db.$executeRaw`INSERT INTO "FeedbackRating"("feedbackId","skillId",rating,comment,"updatedAt") VALUES(${feedback[i]}::uuid,${skill.id}::uuid,4.3,'Legacy per-skill comment',CURRENT_TIMESTAMP)`;
      }
      for (const gameId of games)
        await db.$executeRaw`INSERT INTO "FeedbackMatch"("feedbackId","matchId") VALUES(${feedback[0]}::uuid,${gameId}::uuid)`;
      const { main: verifyMain } = require("../scripts/migrations/runner.cjs");
      const {
        startBackend,
      } = require("../scripts/migrations/start-backend.cjs");
      let serving = false;
      await assert.rejects(
        startBackend({
          verify: () => verifyMain(["verify"], env),
          serve: () => {
            serving = true;
          },
        }),
        /27/,
      );
      assert.equal(serving, false);
      const before = await snapshot(db);
      assert.ok(
        run(join(root, "scripts/migrations/runner.cjs"), ["plan"]).includes(
          '"applied":23',
        ),
      );
      await assert.rejects(
        db.match.findMany({ take: 1, include: { participants: true } }),
      );
      if (process.env.TEST_MIGRATION_SKIP_BACKUP === "1") {
        delete env.MIGRATION_BACKUP_REFERENCE;
        env.MIGRATION_SKIP_BACKUP = "true";
      }
      const deployed = run(join(root, "scripts/migrations/runner.cjs"), [
        "deploy",
        "--execute",
        "--confirm-database",
        name,
      ]);
      assert.ok(deployed.includes('"sourceDataPreserved":true'));
      if (process.env.TEST_MIGRATION_SKIP_BACKUP === "1") {
        assert.ok(deployed.includes('"backupReferenceProvided":false'));
        assert.ok(deployed.includes('"backupSkipped":true'));
      }
      await startBackend({
        verify: () => verifyMain(["verify"], env),
        serve: () => {
          serving = true;
        },
      });
      assert.equal(serving, true);
      assertPreserved(before, await snapshot(db));
      assert.equal(
        (
          await db.matchParticipant.findMany({
            where: { id: { in: playerIds } },
          })
        ).every((p) => p.status === "ACCEPTED" && p.invitedById === null),
        true,
      );
      const oldGuest = await db.feedback.findUniqueOrThrow({
        where: { id: feedback[2] },
      });
      assert.equal(oldGuest.guestSubmissionAuthorization, null);
      assert.equal(oldGuest.authorCommentSharingAllowed, false);
      assert.equal(oldGuest.analyticsAllowed, true);
      assert.equal(await db.feedbackMatchClaim.count(), 2);
      const pending = await db.matchParticipant.create({
        data: {
          matchId: games[1],
          userId: "user_invited",
          invitedById: "user_owner",
          status: "PENDING",
        },
      });
      await db.matchParticipant.update({
        where: { id: pending.id },
        data: { status: "ACCEPTED", respondedAt: new Date() },
      });
      await db.privacyPreferenceEvent.create({
        data: {
          clerkUserId: "user_owner",
          preferenceKey: "showApprovedFeedback",
          previousValue: false,
          newValue: false,
          requestId: randomUUID(),
          status: "APPLIED",
        },
      });
      run(join(root, "scripts/migrations/runner.cjs"), ["verify"]);
      if (process.env.TEST_MIGRATION_DOMAIN_TESTS === "1") {
        const suites = [
          "match-invitations",
          "feedback-approvals",
          "guest-reviewer-privacy",
          "account-feedback-privacy",
          "legacy-feedback-compatibility",
        ];
        const result = spawnSync(
          process.execPath,
          [
            join(root, "node_modules/jest/bin/jest.js"),
            "--runInBand",
            ...suites.map(
              (suite) => `test/integration/${suite}.integration.spec.ts`,
            ),
          ],
          {
            cwd: root,
            env: { ...env, TEST_DATABASE_URL: url.href },
            encoding: "utf8",
            timeout: 180000,
          },
        );
        console.log(
          (result.stdout + result.stderr)
            .split("\n")
            .filter((line) => /Test Suites:|Tests:|Time:/.test(line))
            .join("\n"),
        );
        assert.equal(result.status, 0, result.stdout + result.stderr);
      }
      // Rerun is a no-op and preserves all records, including new preference values.
      run(join(root, "scripts/migrations/runner.cjs"), [
        "deploy",
        "--execute",
        "--confirm-database",
        name,
      ]);
      const migrationRows =
        await db.$queryRaw`SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
      assert.equal(migrationRows.length, 27);
      console.log(
        "Local 23 -> 27 upgrade, legacy fingerprints, accepted statuses, canonical claims, invitation acceptance, privacy audit and no-op rerun passed.",
      );
    } finally {
      await db.$disconnect();
      if (created)
        await admin.$executeRawUnsafe(`DROP DATABASE "${name}" WITH (FORCE)`);
      await admin.$disconnect();
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
