const { createHash } = require("node:crypto");
const { readFileSync, readdirSync, writeFileSync } = require("node:fs");
const { join, resolve } = require("node:path");
const root = resolve(__dirname, "../..");
function inventory() {
  return readdirSync(join(root, "prisma/migrations"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => ({
      name,
      sha256: createHash("sha256")
        .update(
          readFileSync(join(root, "prisma/migrations", name, "migration.sql")),
        )
        .digest("hex"),
    }));
}
if (require.main === module) {
  if (process.argv[2] !== "--write")
    throw Error(
      "Usage: node scripts/migrations/manifest.cjs --write (review and commit the resulting manifest)",
    );
  writeFileSync(
    join(__dirname, "manifest.json"),
    JSON.stringify(
      { prismaVersion: "6.19.3", migrations: inventory() },
      null,
      2,
    ) + "\n",
  );
  console.log(
    `Wrote ${inventory().length} migration checksums. No database connection was made.`,
  );
}
module.exports = { root, inventory };
