import { readFileSync } from "node:fs";
import { join } from "node:path";

it("keeps the separately deployable frontend profile policy identical to the backend", () => {
  const backend = readFileSync(
    join(process.cwd(), "src/common/player-profile.ts"),
    "utf8",
  );
  const frontend = readFileSync(
    join(process.cwd(), "frontend/src/lib/player-profile.ts"),
    "utf8",
  );
  const policy = (text: string) => {
    const start = text.indexOf("export const PROFILE_LIMITS");
    expect(start).toBeGreaterThanOrEqual(0);
    return text.slice(start).trim();
  };
  expect(policy(frontend)).toBe(policy(backend));
  expect(frontend).not.toMatch(/export\s+\*\s+from/);
});
