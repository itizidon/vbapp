/** Private Clerk metadata migration. Read-only by default; never logs birthdays or measurements. */
import { PrismaClient } from "@prisma/client";
import { parseArgs, parseEnv } from "node:util";
import { readFileSync } from "node:fs";
import { ClerkUserService } from "./users";
import { clerkRetry } from "./retry";
import { isClerkUserId } from "./metadata";
import type { PrismaService } from "../../prisma/prisma.service";
class MigrationError extends Error {}
export function migrationOptions(args: string[], env = process.env) {
  const { values } = parseArgs({
    args,
    options: {
      "env-file": { type: "string" },
      all: { type: "boolean" },
      "player-id": { type: "string" },
      "dry-run": { type: "boolean" },
      execute: { type: "boolean" },
      "allow-production": { type: "boolean" },
      "confirm-clerk-instance": { type: "string" },
      "batch-size": { type: "string", default: "50" },
      after: { type: "string" },
    },
  });
  if (values["env-file"]) {
    const loaded = parseEnv(readFileSync(values["env-file"], "utf8"));
    for (const key of ["DATABASE_URL", "CLERK_SECRET_KEY"])
      if (env[key] && loaded[key] && env[key] !== loaded[key])
        throw new MigrationError(
          "Inherited settings conflict with the explicit environment file. Unset them before retrying.",
        );
    Object.assign(env, loaded);
  }
  if (!!values.all === !!values["player-id"])
    throw new MigrationError(
      "Choose exactly one --all or --player-id user_... scope.",
    );
  if (
    (values["player-id"] && !isClerkUserId(values["player-id"])) ||
    (values.after && !isClerkUserId(values.after))
  )
    throw new MigrationError("Invalid Clerk user ID.");
  if (values.after && !values.all)
    throw new MigrationError("--after requires --all.");
  const batchSize = Number(values["batch-size"]);
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100)
    throw new MigrationError("Batch size must be 1–100.");
  if (!env.CLERK_SECRET_KEY || !env.CLERK_ISSUER || !env.DATABASE_URL)
    throw new MigrationError(
      "Select a complete backend environment with DATABASE_URL, CLERK_SECRET_KEY and CLERK_ISSUER.",
    );
  const instance = new URL(env.CLERK_ISSUER).hostname;
  const execute = !!values.execute && !values["dry-run"];
  const production =
    env.CLERK_SECRET_KEY.startsWith("sk_live_") ||
    env.APP_ENV === "production" ||
    (env.NODE_ENV === "production" && env.APP_ENV !== "qa");
  if (
    execute &&
    production &&
    (!values["allow-production"] ||
      values["confirm-clerk-instance"] !== instance)
  )
    throw new MigrationError(
      "Production writes require --allow-production and --confirm-clerk-instance with the exact Clerk issuer hostname shown in preview.",
    );
  return {
    instance,
    execute,
    production,
    batchSize,
    playerId: values["player-id"],
    after: values.after,
  };
}
export async function main(args = process.argv.slice(2)) {
  const o = migrationOptions(args);
  console.log(
    JSON.stringify({
      tool: "clerk-profile-migration",
      instance: o.instance,
      execute: o.execute,
      production: o.production,
      scope: o.playerId ?? "all users",
    }),
  );
  const db = new PrismaClient() as PrismaService,
    users = new ClerkUserService(db);
  const counts = {
    inspected: 0,
    changed: 0,
    skipped: 0,
    failed: 0,
    birthDateMissing: 0,
    heightMissing: 0,
  };
  const issues: Record<string, number> = {};
  try {
    const [schema] = await db.$queryRaw<
      { legacy: boolean }[]
    >`SELECT to_regclass('public."User"') IS NOT NULL AS legacy`;
    if (schema.legacy)
      throw new MigrationError(
        "A legacy PostgreSQL User table remains. Review its explicit Clerk cutover/mapping before running this metadata-only migration; no users were changed.",
      );
    let cursor = o.after;
    do {
      const page = o.playerId
        ? [await users.getUserById(o.playerId, true)]
        : (
            await clerkRetry(() =>
              users.client().users.getUserList({
                limit: o.batchSize,
                orderBy: "+created_at",
                ...(cursor ? { startingAfter: cursor } : {}),
              }),
            )
          ).data;
      if (!page.length) break;
      for (const user of page) {
        counts.inspected++;
        try {
          const result = await users.migrateProfileFields(user.id, o.execute);
          result.changed ? counts.changed++ : counts.skipped++;
          if (result.birthDateMissing) counts.birthDateMissing++;
          if (result.heightMissing) counts.heightMissing++;
          for (const code of result.issues)
            issues[code] = (issues[code] ?? 0) + 1;
        } catch {
          counts.failed++;
          console.error(
            JSON.stringify({
              userId: user.id,
              status: "FAILED",
              message:
                "Profile migration failed; original sensitive values are omitted. Rerun to retry.",
            }),
          );
        }
      }
      const next = page[page.length - 1].id;
      if (next === cursor)
        throw new MigrationError(
          "Clerk pagination did not advance; no automatic retry.",
        );
      cursor = next;
      if (o.playerId) break;
    } while (true);
    console.log(
      JSON.stringify({
        ...counts,
        issues,
        execute: o.execute,
        lastCursor: cursor,
        retryFailuresByRerunning: counts.failed > 0,
      }),
    );
    if (counts.failed) process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
if (require.main === module)
  main().catch((error) => {
    console.error(
      error instanceof MigrationError
        ? error.message
        : "Profile migration stopped. Verify the selected environment and migration options; no sensitive profile values are logged.",
    );
    process.exitCode = 1;
  });
