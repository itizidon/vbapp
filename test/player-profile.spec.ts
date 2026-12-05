import {
  calculateAge,
  validateBirthDate,
  feetAndInchesToTotalInches,
  totalInchesToFeetAndInches,
  centimetersToRoundedInches,
  validatePlayerProfile,
  formatHeight,
} from "../src/common/player-profile";
import {
  profileFieldPlan,
  coachingProfile,
} from "../src/auth/clerk/profile-fields";
import { privatePlayer } from "../src/auth/clerk/metadata";
import { migrationOptions } from "../src/auth/clerk/profile-migration";
import { clerkRetry } from "../src/auth/clerk/retry";

describe("UTC birthday arithmetic", () => {
  it.each([
    ["2027-06-14", 28],
    ["2027-06-15", 29],
    ["2027-06-16", 29],
    ["2026-12-31", 28],
    ["2027-01-01", 28],
  ])("computes age on %s", (day, age) =>
    expect(calculateAge("1998-06-15", day)).toBe(age),
  );
  it("uses March 1 for February 29 birthdays in common years", () => {
    expect(calculateAge("2000-02-29", "2027-02-28")).toBe(26);
    expect(calculateAge("2000-02-29", "2027-03-01")).toBe(27);
    expect(calculateAge("2000-02-29", "2028-02-28")).toBe(27);
    expect(calculateAge("2000-02-29", "2028-02-29")).toBe(28);
  });
  it.each([
    "",
    null,
    undefined,
    "2027-02-30",
    "2027-02-29",
    "1900-02-29",
    "2027-13-01",
    "2027-00-10",
    "2027-04-31",
    "2028-01-01",
    "2000-2-02",
    "0000-01-01",
  ])("rejects invalid or future date %s", (value) => {
    expect(validateBirthDate(value, "2027-06-15")).toBe(false);
    expect(calculateAge(value, "2027-06-15")).toBeNull();
  });
  it("accepts Gregorian leap years and remains date-only across timezone boundaries", () => {
    expect(validateBirthDate("2000-02-29", "2027-06-15")).toBe(true);
    expect(
      calculateAge("1998-06-15", new Date("2027-06-14T20:30:00-04:00")),
    ).toBe(29);
    expect(
      calculateAge("1998-06-15", new Date("2027-06-15T01:00:00+02:00")),
    ).toBe(28);
  });
  it("enforces onboarding age and height limits", () => {
    expect(() =>
      validatePlayerProfile(
        { birthDate: "2020-01-01", heightInches: 68 },
        "2027-06-15",
      ),
    ).toThrow("13");
    expect(() =>
      validatePlayerProfile(
        { birthDate: "1900-01-01", heightInches: 68 },
        "2027-06-15",
      ),
    ).toThrow("120");
    expect(
      validatePlayerProfile(
        { birthDate: "1998-06-15", heightInches: 68 },
        "2027-06-15",
      ),
    ).toEqual({ birthDate: "1998-06-15", heightInches: 68 });
  });
});
describe("whole-inch heights", () => {
  it.each([
    [5, 0, 60],
    [5, 5, 65],
    [5, 8, 68],
    [5, 11, 71],
    [6, 0, 72],
    [6, 2, 74],
  ])("converts %s feet %s inches", (feet, inches, total) => {
    expect(feetAndInchesToTotalInches(feet, inches)).toBe(total);
    expect(totalInchesToFeetAndInches(total)).toEqual({ feet, inches });
  });
  it.each([
    [-1, 0],
    [5, -1],
    [5, 12],
    [5, 1.5],
    [NaN, 1],
    [5, Infinity],
    [5.5, 0],
    [0, 0],
  ])("rejects invalid components %s/%s", (feet, inches) =>
    expect(() => feetAndInchesToTotalInches(feet, inches)).toThrow(),
  );
  it("rounds known centimeters once, formats display, and rejects ambiguous/invalid units", () => {
    expect(centimetersToRoundedInches(172.72)).toBe(68);
    expect(centimetersToRoundedInches(180)).toBe(71);
    expect(centimetersToRoundedInches("180")).toBeNull();
    expect(centimetersToRoundedInches(-180)).toBeNull();
    expect(formatHeight(68)).toBe("5′8″");
  });
});
describe("legacy profile planning", () => {
  it("keeps a legacy age without inventing a birthday or current age", () => {
    const p = profileFieldPlan({ age: 28, heightCm: 172.72 });
    expect(p).toMatchObject({
      birthDate: null,
      age: null,
      legacyAge: 28,
      heightInches: 68,
      patch: { legacyAge: 28, heightInches: 68 },
      cleanup: { age: null, heightCm: null },
    });
    expect(p.patch).not.toHaveProperty("birthDate");
  });
  it("preserves canonical values over conflicting legacy fields", () => {
    const p = profileFieldPlan({
      birthDate: "1998-06-15",
      age: 28,
      legacyAge: 27,
      heightInches: 68,
      heightCm: 198,
    });
    expect(p).toMatchObject({
      birthDate: "1998-06-15",
      heightInches: 68,
      legacyAge: null,
      patch: {},
      cleanup: { age: null, legacyAge: null, heightCm: null },
    });
    expect(p.issues).toContain("CONFLICTING_HEIGHTS_CANONICAL_PRESERVED");
  });
  it("skips invalid/unknown units and reports conflicts without discarding original ages", () => {
    const p = profileFieldPlan({
      age: 30,
      legacyAge: 28,
      height: 180,
      heightCm: -5,
      birthDate: "1998-02-30",
    });
    expect(p.birthDate).toBeNull();
    expect(p.heightInches).toBeNull();
    expect(p.cleanup).not.toHaveProperty("age");
    expect(p.issues).toEqual(
      expect.arrayContaining([
        "INVALID_BIRTH_DATE",
        "INVALID_LEGACY_HEIGHT_CM",
        "UNKNOWN_HEIGHT_UNIT_PRESERVED",
        "CONFLICTING_LEGACY_AGES",
      ]),
    );
    expect(profileFieldPlan({}).changed).toBe(false);
    expect(profileFieldPlan({ heightInches: 68, legacyAge: 28 }).changed).toBe(
      false,
    );
  });
  it("does not drop trusted roles or other valid profile fields when a measurement is invalid", () => {
    const u = {
      privateMetadata: {
        bvbtips: {
          version: 1,
          role: "ADMIN",
          birthDate: "not-a-date",
          heightInches: "wrong",
          age: 28,
          heightCm: 180,
          aiCoachingEnabled: true,
          extra: "preserve in storage",
        },
      },
    };
    expect(privatePlayer(u)).toMatchObject({
      role: "ADMIN",
      birthDate: null,
      heightInches: 71,
      legacyAge: 28,
      aiCoachingEnabled: true,
    });
  });
  it("sends only derived age and explicit inches to AI, never birthdays or legacy ages", () => {
    const raw = {
      birthDate: "1998-06-15",
      heightInches: 68,
      age: 99,
      secret: "private",
      assessment: { overallLevel: "BB", ratings: [] },
    };
    const p = coachingProfile({ privateMetadata: { bvbtips: raw } });
    expect(p).toMatchObject({
      age: calculateAge(raw.birthDate),
      heightInches: 68,
      overallLevel: "BB",
    });
    expect(JSON.stringify(p)).not.toMatch(
      /1998-06-15|birthDate|legacyAge|secret/,
    );
    expect(
      coachingProfile({
        privateMetadata: { bvbtips: { age: 28, heightCm: 180 } },
      }).age,
    ).toBeNull();
  });
});
describe("metadata migration controls", () => {
  const env = () => ({
    DATABASE_URL: "postgresql://unused:unused@localhost/sports",
    CLERK_SECRET_KEY: "sk_test_fixture",
    CLERK_ISSUER: "https://clerk.fixture.test",
    APP_ENV: "local",
  });
  it("requires a scope, defaults to preview, and enforces exact production instance confirmation", () => {
    expect(() => migrationOptions([], env())).toThrow("scope");
    expect(migrationOptions(["--all"], env()).execute).toBe(false);
    const prod = {
      ...env(),
      CLERK_SECRET_KEY: "sk_live_fixture",
      APP_ENV: "production",
    };
    expect(() => migrationOptions(["--all", "--execute"], prod)).toThrow(
      "Production",
    );
    expect(() =>
      migrationOptions(
        [
          "--all",
          "--execute",
          "--allow-production",
          "--confirm-clerk-instance",
          "wrong.test",
        ],
        prod,
      ),
    ).toThrow();
    expect(
      migrationOptions(
        [
          "--all",
          "--execute",
          "--allow-production",
          "--confirm-clerk-instance",
          "clerk.fixture.test",
        ],
        prod,
      ).execute,
    ).toBe(true);
  });
  it("retries rate limits a bounded number of times", async () => {
    const work = jest
        .fn()
        .mockRejectedValueOnce({ status: 429 })
        .mockResolvedValue("ok"),
      pause = jest.fn().mockResolvedValue(undefined);
    expect(await clerkRetry(work, pause)).toBe("ok");
    expect(pause).toHaveBeenCalledTimes(1);
    work.mockReset().mockRejectedValue({ status: 429 });
    await expect(clerkRetry(work, pause)).rejects.toMatchObject({
      status: 429,
    });
    expect(work).toHaveBeenCalledTimes(4);
  });
});
