import {
  TREND_METRICS,
  TREND_PERIODS,
  TREND_SOURCES,
  TREND_AGGREGATIONS,
  TREND_STATUSES,
  TREND_ROLLING_DAYS,
} from "./trends.constants";
export { TREND_STATUSES } from "./trends.constants";
import { PRIVACY_NOTICE_VERSION } from "../feedback/privacy";
import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { PerformanceTrendInput } from "./trends.models";
import { dateRangeBounds } from "../common/date-range";
export const TREND_SKILLS = [
  "attack",
  "defense",
  "passing",
  "setting",
  "serving",
];
export function localDay(date: Date, timeZone: string) {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  return ["year", "month", "day"]
    .map((key) => p.find((x) => x.type === key)!.value)
    .join("-");
}
export function trendBounds(period: string, timeZone: string, now: Date) {
  const date = localDay(now, timeZone),
    d = new Date(date + "T00:00:00Z");
  if (period === "ALL") return undefined;
  if (period === "1W") d.setUTCDate(d.getUTCDate() - 6);
  else if (period === "YTD") d.setUTCMonth(0, 1);
  else {
    const months = period === "1M" ? 1 : period === "3M" ? 3 : 12,
      day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - months);
    d.setUTCDate(
      Math.min(
        day,
        new Date(
          Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
        ).getUTCDate(),
      ),
    );
  }
  const target = d.getTime();
  let guess = target;
  for (let i = 0; i < 4; i++) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(guess));
    const p = (key: string) => Number(parts.find((x) => x.type === key)!.value);
    const offset = Date.UTC(
      p("year"),
      p("month") - 1,
      p("day"),
      p("hour"),
      p("minute"),
      p("second"),
    );
    const next = guess + target - offset;
    if (next === guess) break;
    guess = next;
  }
  return new Date(guess);
}
export function normalizeTrends(
  input: PerformanceTrendInput = {},
  now = new Date(),
) {
  if (input.cursor && input.cursor.length > 4096)
    throw new BadRequestException("Invalid trend cursor");
  // ValidationPipe creates a DTO instance with optional undefined properties.
  // Neither those properties nor nullable optional filters should erase defaults.
  const provided = Object.fromEntries(
    Object.entries(input ?? {}).filter(
      ([, value]) => value !== undefined && value !== null,
    ),
  ) as PerformanceTrendInput;
  const o = {
    metric: "SKILL_RATINGS",
    period: "1M",
    feedbackSource: "ALL_RECEIVED",
    aggregation: "DAILY_AVERAGE",
    compareApprovedVsAll: false,
    rollingDays: 7,
    timeZone: "UTC",
    limit: 100,
    ...provided,
  };
  if (
    !TREND_METRICS.includes(o.metric) ||
    !TREND_PERIODS.includes(o.period) ||
    !TREND_SOURCES.includes(o.feedbackSource) ||
    !TREND_AGGREGATIONS.includes(o.aggregation) ||
    !TREND_ROLLING_DAYS.includes(o.rollingDays) ||
    !Number.isInteger(o.limit) ||
    o.limit < 1 ||
    o.limit > 200
  )
    throw new BadRequestException("Invalid trend settings");
  try {
    if (o.timeZone.length > 80) throw Error();
    new Intl.DateTimeFormat("en", { timeZone: o.timeZone }).format();
  } catch {
    throw new BadRequestException("Invalid time zone");
  }
  if (
    o.skillCategories &&
    (o.skillCategories.length > 5 ||
      new Set(o.skillCategories).size !== o.skillCategories.length)
  )
    throw new BadRequestException("Select up to five distinct skills");
  if (
    o.feedbackStatuses &&
    (o.feedbackStatuses.length > 3 ||
      o.feedbackStatuses.some((s) => !TREND_STATUSES.includes(s)))
  )
    throw new BadRequestException("Invalid feedback statuses");
  dateRangeBounds(o.from, o.before);
  const before = o.before && o.before < now ? o.before : now,
    from = o.from ?? trendBounds(o.period, o.timeZone, before);
  dateRangeBounds(from, before);
  return {
    ...o,
    from,
    before,
    statuses:
      o.feedbackSource === "APPROVED_ONLY"
        ? ["PUBLISHED"]
        : o.feedbackSource === "CUSTOM"
          ? (o.feedbackStatuses ?? [])
          : TREND_STATUSES,
  };
}
// Recipient visibility and numerical permission are both required. This is not AI or internal-rating eligibility.
export function trendReadScope(actor: string) {
  return Prisma.sql`
 f."recipientId"=${actor} AND f.status IN ('PUBLISHED','PENDING','REJECTED')
 AND (NOT f."approvalRequired" OR (f.status='PUBLISHED' AND feedback_reviewer_approved(f)))
 AND NOT EXISTS(SELECT 1 FROM "FeedbackAnalysisJob" j WHERE j."feedbackId"=f.id AND j.moderation NOT IN ('ALLOW','UNASSESSED'))
 AND (((f."reviewerId" IS NOT NULL OR f."guestSubmissionAuthorization" IS NULL) AND f."privateAnalyticsAllowed" AND f."privateAnalyticsConsentAt" IS NOT NULL AND f."privacyNoticeVersion"=${PRIVACY_NOTICE_VERSION}) OR guest_feedback_purpose(f,'PRIVATE_ANALYTICS'))
`;
}
export function trendCursorScope(
  actor: string,
  o: ReturnType<typeof normalizeTrends>,
  skills: string[],
) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        actor,
        o.metric,
        o.timeZone,
        o.from?.toISOString(),
        o.before.toISOString(),
        o.feedbackSource,
        o.statuses,
        skills,
        o.aggregation,
        o.rollingDays,
        o.compareApprovedVsAll,
      ]),
    )
    .digest("hex");
}
