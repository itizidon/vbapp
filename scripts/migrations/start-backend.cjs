// Verification only: schema changes belong exclusively to the reviewed pre-deploy job.
const { join } = require("node:path");
const { main } = require("./runner.cjs");
async function startBackend({
  verify = () => main(["verify"]),
  serve = () => require(join(__dirname, "../../dist/src/main.js")),
} = {}) {
  await verify();
  console.log("Database schema verified. Starting the BVBTips backend.");
  return serve();
}
if (require.main === module) {
  startBackend().catch((error) => {
    console.error(
      "Backend startup blocked: " +
        (error instanceof Error && !error.name.startsWith("Prisma")
          ? error.message
          : "Database schema verification failed. Inspect the migration preview before serving requests."),
    );
    process.exitCode = 1;
  });
}
module.exports = { startBackend };
