import {
  fixtureId,
  scenario,
  localSeedOptions,
} from "../prisma/seed-feedback-demo";
import { isUUID } from "class-validator";
const env = () => ({
  DATABASE_URL: "postgresql://test:PRIVATE@localhost:5432/sports",
  NODE_ENV: "development",
  APP_ENV: "local",
  CLERK_SECRET_KEY: "sk_test_fixture",
});
it("builds stable valid seed IDs isolated by player and row", () => {
  expect(isUUID(fixtureId("user_a", "feedback:1"))).toBe(true);
  expect(fixtureId("user_a", "feedback:1")).toBe(
    fixtureId("user_a", "feedback:1"),
  );
  expect(fixtureId("user_a", "feedback:1")).not.toBe(
    fixtureId("user_b", "feedback:1"),
  );
  expect(fixtureId("user_a", "feedback:1")).not.toBe(
    fixtureId("user_a", "feedback:2"),
  );
});
it("defaults to 80 preview records and dry-run suppresses execution", () => {
  expect(
    localSeedOptions(["--email", "example@example.test"], env()),
  ).toMatchObject({ count: 80, execute: false });
  expect(
    localSeedOptions(
      ["--player-id", "user_fixture", "--execute", "--dry-run"],
      env(),
    ).execute,
  ).toBe(false);
});
it.each([
  { ...env(), APP_ENV: "production" },
  { ...env(), NODE_ENV: "production" },
  {
    ...env(),
    DATABASE_URL: "postgresql://test:PRIVATE@remote.fixture/railway",
  },
  { ...env(), CLERK_SECRET_KEY: "sk_live_fixture" },
])("blocks production, remote databases, and live Clerk accounts", (values) => {
  expect(() =>
    localSeedOptions(["--email", "example@example.test", "--execute"], values),
  ).toThrow();
});
it.each(["0", "101", "bad", "2.5"])(
  "rejects invalid sample count %s",
  (value) => {
    expect(() =>
      localSeedOptions(
        ["--email", "example@example.test", "--count", value],
        env(),
      ),
    ).toThrow();
  },
);
it("produces guest history plus approved, pending and rejected user reviews and approval inbox records", () => {
  const states = Array.from({ length: 80 }, (_, i) => scenario(i));
  expect(states.filter((s) => s.guest)).toHaveLength(10);
  expect(states.filter((s) => s.inbox)).toHaveLength(30);
  expect(states.filter((s) => s.status === "PENDING")).toHaveLength(20);
  expect(states.filter((s) => s.status === "REJECTED")).toHaveLength(20);
  expect(states.filter((s) => s.status === "PUBLISHED")).toHaveLength(40);
  expect(
    states.every((s) => !s.guest || (!s.assigned && s.status === "PUBLISHED")),
  ).toBe(true);
});
