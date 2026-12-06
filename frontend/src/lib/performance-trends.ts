import type { AnalyticsCategory } from "./analytics";
export const DEFAULT_TRENDS_SETTINGS = {
  metric: "SKILL_RATINGS",
  timeRange: "1M",
  feedbackSource: "ALL_RECEIVED",
  selectedSkills: ["ATTACKING", "DEFENSE", "PASSING", "SETTING", "SERVING"],
  aggregation: "DAILY_AVERAGE",
  compareApprovedVsAll: false,
} as const;
export type FeedbackSource = "ALL_RECEIVED" | "APPROVED_ONLY" | "CUSTOM";
export interface TrendCategory extends AnalyticsCategory {
  slug: string;
}
export interface TrendPoint {
  date: string;
  skillId: string;
  dataset: string;
  average: number;
  count: number;
}
export interface TrendReview {
  feedbackId: string;
  skillId: string;
  submittedAt: string;
  rating: number;
  status: string;
  matchIds: string[];
}
export interface WinPoint {
  date: string;
  wins: number;
  losses: number;
  ties: number;
  scoredMatches: number;
  rateWins?:number;
  rateLosses?:number;
  winRate: number | null;
}
export interface TrendsData {
  categories: TrendCategory[];
  points: TrendPoint[];
  summaries: {
    dataset: string;
    average: number | null;
    reviewCount: number;
    observationCount: number;
  }[];
  reviews: TrendReview[];
  wins: WinPoint[];
  nextCursor: string | null;
  from: string | null;
  before: string;
  timeZone: string;
  feedbackSource: FeedbackSource;
}
export const TRENDS_QUERY = `query PerformanceTrends($filters:PerformanceTrendInput!){myPerformanceTrends(filters:$filters){categories{id name slug description} points{date skillId dataset average count} summaries{dataset average reviewCount observationCount} reviews{feedbackId skillId submittedAt rating status matchIds} wins{date wins losses ties scoredMatches rateWins rateLosses winRate} nextCursor from before timeZone feedbackSource}}`;
export const sourceLabel = (source: FeedbackSource) =>
  source === "ALL_RECEIVED"
    ? "All Received"
    : source === "APPROVED_ONLY"
      ? "Approved Only"
      : "Custom";
export const skillLabel = (skill: TrendCategory) =>
  skill.slug === "attack" ? "Attacking" : skill.name;
// Add a missing value between recorded days, never a fabricated rating or loss.
export function gapRows<T extends { timestamp: number }>(rows: T[]) {
  return rows.flatMap((r, i) =>
    i && r.timestamp - rows[i - 1].timestamp > 86400000
      ? [{ timestamp: rows[i - 1].timestamp + 86400000 }, r]
      : [r],
  );
}
