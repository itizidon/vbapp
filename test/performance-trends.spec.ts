import {
  normalizeTrends,
  trendBounds,
  trendCursorScope,
  trendReadScope,
} from "../src/analytics/trends";
describe("private exploratory trends settings", () => {
  it("defaults backend to all received, monthly skill daily averages without changing legacy queries", () => {
    expect(normalizeTrends()).toMatchObject({
      feedbackSource: "ALL_RECEIVED",
      metric: "SKILL_RATINGS",
      period: "1M",
      aggregation: "DAILY_AVERAGE",
      statuses: ["PUBLISHED", "PENDING", "REJECTED"],
    });
  });
  it("handles local month/year clamping, midnight and DST", () => {
    expect(
      trendBounds(
        "1M",
        "America/New_York",
        new Date("2026-03-31T15:00:00Z"),
      )?.toISOString(),
    ).toBe("2026-02-28T05:00:00.000Z");
    expect(
      trendBounds(
        "1W",
        "America/New_York",
        new Date("2026-03-10T15:00:00Z"),
      )?.toISOString(),
    ).toBe("2026-03-04T05:00:00.000Z");
    expect(
      trendBounds(
        "YTD",
        "America/New_York",
        new Date("2026-12-06T01:00:00Z"),
      )?.toISOString(),
    ).toBe("2026-01-01T05:00:00.000Z");
    expect(trendBounds("ALL", "UTC", new Date())).toBeUndefined();
  });
  it.each([
    { feedbackSource: "EVERYTHING" },
    { feedbackStatuses: ["HIDDEN"] },
    { timeZone: "not/timezone" },
    { limit: 9999 },
    { rollingDays: 5 },
    { skillCategories: ["a", "a"] },
  ])("rejects invalid settings %j", (input) =>
    expect(() => normalizeTrends(input)).toThrow(),
  );
  it("preserves approved-only and empty custom choices", () => {
    expect(
      normalizeTrends({ feedbackSource: "APPROVED_ONLY" }).statuses,
    ).toEqual(["PUBLISHED"]);
    expect(
      normalizeTrends({ feedbackSource: "CUSTOM", feedbackStatuses: [] })
        .statuses,
    ).toEqual([]);
  });
  it("keeps pagination scoped to actor and filters", () => {
    const o = normalizeTrends();
    expect(trendCursorScope("a", o, ["x"])).not.toBe(
      trendCursorScope("b", o, ["x"]),
    );
    expect(trendReadScope("a").text).toContain("approvalRequired");
  });
});
