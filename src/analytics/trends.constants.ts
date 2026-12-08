// Keep the existing GraphQL String contracts; validate their supported values at the API boundary.
export const TREND_METRICS: readonly string[] = ["SKILL_RATINGS", "WIN_RATE"];
export const TREND_PERIODS: readonly string[] = [
  "1W",
  "1M",
  "3M",
  "YTD",
  "1Y",
  "ALL",
];
export const TREND_SOURCES: readonly string[] = [
  "ALL_RECEIVED",
  "APPROVED_ONLY",
  "CUSTOM",
];
export const TREND_AGGREGATIONS: readonly string[] = [
  "DAILY_AVERAGE",
  "INDIVIDUAL",
  "ROLLING_AVERAGE",
];
export const TREND_STATUSES: readonly string[] = [
  "PUBLISHED",
  "PENDING",
  "REJECTED",
];
export const TREND_ROLLING_DAYS: readonly number[] = [7, 30];
