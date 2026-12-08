import { createValidationPipe } from "../src/common/validation";
import { PerformanceTrendInput } from "../src/analytics/trends.models";
import { normalizeTrends } from "../src/analytics/trends";
import { randomUUID } from "node:crypto";
const pipe = createValidationPipe();
const metadata = {
  type: "body" as const,
  metatype: PerformanceTrendInput,
  data: "filters",
};
describe("production analytics input validation", () => {
  it("accepts every supported filter through the strict production pipe", async () => {
    const input = {
      metric: "SKILL_RATINGS",
      period: "1M",
      feedbackSource: "CUSTOM",
      feedbackStatuses: ["PUBLISHED", "PENDING", "REJECTED"],
      skillCategories: [randomUUID()],
      aggregation: "INDIVIDUAL",
      compareApprovedVsAll: false,
      rollingDays: 7,
      timeZone: "America/New_York",
      from: new Date("2026-10-01T04:00:00Z"),
      before: new Date("2026-11-01T04:00:00Z"),
      cursor: "opaque-cursor",
      limit: 100,
    };
    const result = await pipe.transform(input, metadata);
    expect(result).toBeInstanceOf(PerformanceTrendInput);
    for (const key of Object.keys(input))
      expect(result[key]).toEqual(input[key as keyof typeof input]);
  });
  it("converts valid date values without coercing other primitives", async () => {
    const r = await pipe.transform(
      {
        from: "2026-10-01T04:00:00Z",
        before: "2026-11-01T04:00:00Z",
        compareApprovedVsAll: false,
        limit: 1,
      },
      metadata,
    );
    expect(r.from).toEqual(new Date("2026-10-01T04:00:00Z"));
    expect(r.before).toBeInstanceOf(Date);
    expect(r.compareApprovedVsAll).toBe(false);
    expect(r.limit).toBe(1);
  });
  it.each(["recipientId", "userId", "unexpected"])(
    "continues rejecting the unknown field %s",
    async (key) => {
      await expect(
        pipe.transform(
          { metric: "SKILL_RATINGS", [key]: "arbitrary" },
          metadata,
        ),
      ).rejects.toMatchObject({
        response: {
          message: expect.arrayContaining([`property ${key} should not exist`]),
        },
      });
    },
  );
  it.each([
    { metric: "INVALID" },
    { period: "2D" },
    { feedbackSource: "PUBLIC" },
    { feedbackStatuses: ["HIDDEN"] },
    { feedbackStatuses: "PENDING" },
    { feedbackStatuses: ["PENDING", "PENDING"] },
    { skillCategories: ["passing"] },
    { skillCategories: Array.from({ length: 6 }, () => randomUUID()) },
    { skillCategories: "not-an-array" },
    { aggregation: "OTHER" },
    { compareApprovedVsAll: "false" },
    { compareApprovedVsAll: 0 },
    { rollingDays: 8 },
    { rollingDays: "7" },
    { rollingDays: 7.5 },
    { timeZone: "Invalid/Timezone" },
    { timeZone: 12 },
    { timeZone: "x".repeat(81) },
    { from: "not-a-date" },
    { before: "invalid" },
    { cursor: 42 },
    { cursor: "" },
    { cursor: "x".repeat(4097) },
    { limit: 0 },
    { limit: 201 },
    { limit: 1.5 },
    { limit: "10" },
  ])("rejects genuinely invalid filter values: %j", async (input) => {
    await expect(pipe.transform(input, metadata)).rejects.toThrow();
  });
  it("preserves All Received defaults after transformation of an empty DTO", async () => {
    const r = await pipe.transform({}, metadata);
    expect(normalizeTrends(r)).toMatchObject({
      metric: "SKILL_RATINGS",
      period: "1M",
      feedbackSource: "ALL_RECEIVED",
      aggregation: "DAILY_AVERAGE",
      compareApprovedVsAll: false,
      rollingDays: 7,
      limit: 100,
      timeZone: "UTC",
    });
  });
  it("allows empty custom status/category selections and nullable optional fields", async () => {
    const r = await pipe.transform(
      {
        feedbackSource: "CUSTOM",
        feedbackStatuses: [],
        skillCategories: [],
        from: null,
        before: null,
        cursor: null,
      },
      metadata,
    );
    expect(normalizeTrends(r)).toMatchObject({
      feedbackSource: "CUSTOM",
      statuses: [],
      skillCategories: [],
    });
  });
  it("keeps cross-field date validation in the analytics service", async () => {
    const r = await pipe.transform(
      { from: "2026-11-02T00:00:00Z", before: "2026-11-01T00:00:00Z" },
      metadata,
    );
    expect(() => normalizeTrends(r)).toThrow("Start date must be before");
  });
  it.each([7, 30])(
    "accepts supported rolling window %s and the maximum page limit",
    async (rollingDays) => {
      const r = await pipe.transform(
        {
          aggregation: "ROLLING_AVERAGE",
          rollingDays,
          limit: 200,
          compareApprovedVsAll: true,
        },
        metadata,
      );
      expect(r.rollingDays).toBe(rollingDays);
    },
  );
});
