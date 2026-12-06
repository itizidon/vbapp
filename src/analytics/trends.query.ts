import { BadRequestException } from "@nestjs/common";
import { Prisma, PrismaClient } from "@prisma/client";
import {
  PerformanceTrendInput,
  PerformanceTrends,
  TrendPoint,
  TrendSummary,
  TrendReviewPoint,
  TrendWinPoint,
} from "./trends.models";
import { isUUID } from "class-validator";
import {
  normalizeTrends,
  trendReadScope,
  trendCursorScope,
  TREND_SKILLS,
  localDay,
} from "./trends";
export async function readPerformanceTrends(
  db: PrismaClient,
  actor: string,
  input: PerformanceTrendInput = {},
) {
  const o = normalizeTrends(input);
  return db.$transaction(
    async (tx) => {
      const categories = await tx.skill.findMany({
        where: {
          sport: { slug: "beach-volleyball" },
          active: true,
          slug: { in: TREND_SKILLS },
        },
        orderBy: { name: "asc" },
      });
      const selected = o.skillCategories ?? categories.map((c) => c.id);
      if (selected.some((id) => !categories.some((c) => c.id === id)))
        throw new BadRequestException("Unknown volleyball skill");
      if (
        o.metric === "SKILL_RATINGS" &&
        o.compareApprovedVsAll &&
        selected.length > 2
      )
        throw new BadRequestException(
          "Choose one or two skills to compare All Received and Approved",
        );
      const result: PerformanceTrends = {
        categories:categories.map(c=>({...c,description:c.description??undefined})),
        points: [],
        summaries: [],
        reviews: [],
        nextCursor: null as string | null,
        wins: [],
        from: o.from ?? null,
        before: o.before,
        timeZone: o.timeZone,
        feedbackSource: o.feedbackSource,
      };
      const startDay = o.from ? localDay(o.from, o.timeZone) : null;
      if (o.metric === "WIN_RATE") {
        result.wins = await tx.$queryRaw<
          TrendWinPoint[]
        >(Prisma.sql`WITH scored AS (
    SELECT to_char(timezone(${o.timeZone},m."playedAt"),'YYYY-MM-DD') AS date,
      CASE WHEN own.score>max(other.score) THEN 1 ELSE 0 END AS win,
      CASE WHEN own.score<max(other.score) THEN 1 ELSE 0 END AS loss,
      CASE WHEN own.score=max(other.score) THEN 1 ELSE 0 END AS tie
    FROM "Match" m JOIN "Sport" s ON s.id=m."sportId"
    JOIN "MatchParticipant" p ON p."matchId"=m.id AND p."userId"=${actor} AND p.status='ACCEPTED'
    JOIN "MatchTeam" own ON own.id=p."teamId" AND own."matchId"=m.id
    JOIN "MatchTeam" other ON other."matchId"=m.id AND other.id<>own.id
    WHERE s.slug='beach-volleyball' AND m.status='COMPLETED' AND m."playedAt"<${o.before}
      AND own.score IS NOT NULL AND other.score IS NOT NULL
      AND (SELECT count(*) FROM "MatchTeam" t WHERE t."matchId"=m.id)=2
      ${o.from ? Prisma.sql`AND m."playedAt">=${o.from} ${o.aggregation === "ROLLING_AVERAGE" ? Prisma.sql`- interval '30 days'` : Prisma.empty}` : Prisma.empty}
    GROUP BY m.id,own.score
   ), daily AS (SELECT date,sum(win)::int AS wins,sum(loss)::int AS losses,sum(tie)::int AS ties FROM scored GROUP BY date), windowed AS (
    SELECT *,sum(wins) OVER w AS rw,sum(losses) OVER w AS rl FROM daily
    WINDOW w AS (ORDER BY date::date RANGE BETWEEN ${Prisma.raw(`'${o.rollingDays - 1} days'`)}::interval PRECEDING AND CURRENT ROW)
   ) SELECT date,wins,losses,ties,(wins+losses)::int AS "scoredMatches",
    ${o.aggregation === "ROLLING_AVERAGE" ? Prisma.sql`rw` : Prisma.sql`wins`}::int AS "rateWins",${o.aggregation === "ROLLING_AVERAGE" ? Prisma.sql`rl` : Prisma.sql`losses`}::int AS "rateLosses",
    ${o.aggregation === "ROLLING_AVERAGE" ? Prisma.sql`100.0*rw/nullif(rw+rl,0)` : Prisma.sql`100.0*wins/nullif(wins+losses,0)`}::float8 AS "winRate"
   FROM windowed ${startDay ? Prisma.sql`WHERE date>=${startDay}` : Prisma.empty} ORDER BY date`);
        return result;
      }
      const base = Prisma.sql`WITH observations AS (
   SELECT f.id AS "feedbackId",r."skillId",r.rating::float8 AS rating,f.status::text AS status,
      coalesce(f."submittedAt" AT TIME ZONE 'UTC',f."createdAt") AS submitted,
      to_char(timezone(${o.timeZone},coalesce(f."submittedAt" AT TIME ZONE 'UTC',f."createdAt")),'YYYY-MM-DD') AS date
   FROM "Feedback" f JOIN "FeedbackRating" r ON r."feedbackId"=f.id
   JOIN "Skill" s ON s.id=r."skillId" AND s."sportId"=f."sportId" JOIN "Sport" sport ON sport.id=s."sportId"
   WHERE ${trendReadScope(actor)} AND sport.slug='beach-volleyball' AND s.active
    AND r."skillId"=ANY(${selected}::uuid[]) AND coalesce(f."submittedAt" AT TIME ZONE 'UTC',f."createdAt")<${o.before}
    ${o.from ? Prisma.sql`AND coalesce(f."submittedAt" AT TIME ZONE 'UTC',f."createdAt")>=${o.from} ${o.aggregation === "ROLLING_AVERAGE" ? Prisma.sql`- interval '30 days'` : Prisma.empty}` : Prisma.empty}
  ), datasets AS (
   SELECT o.*,d.dataset FROM observations o CROSS JOIN (VALUES ('SELECTED'),('ALL_RECEIVED'),('APPROVED_ONLY')) d(dataset)
   WHERE (d.dataset='SELECTED' AND o.status=ANY(${o.statuses}::text[])) OR d.dataset='ALL_RECEIVED' OR (d.dataset='APPROVED_ONLY' AND o.status='PUBLISHED')
  )`;
      const [points, summaries] = await Promise.all([
        tx.$queryRaw<TrendPoint[]>(Prisma.sql`${base}, daily AS (
    SELECT date,"skillId",dataset,sum(rating) AS total,count(*)::int AS count FROM datasets GROUP BY date,"skillId",dataset
   ), windowed AS (
    SELECT *,sum(total) OVER w AS total_window,sum(count) OVER w AS count_window FROM daily
    WINDOW w AS (PARTITION BY "skillId",dataset ORDER BY date::date RANGE BETWEEN ${Prisma.raw(`'${o.rollingDays - 1} days'`)}::interval PRECEDING AND CURRENT ROW)
   ) SELECT date,"skillId",dataset,${o.aggregation === "ROLLING_AVERAGE" ? Prisma.sql`total_window/count_window` : Prisma.sql`total/count`}::float8 AS average,count FROM windowed
   WHERE dataset=ANY(${o.compareApprovedVsAll ? ["ALL_RECEIVED", "APPROVED_ONLY"] : ["SELECTED"]}::text[]) ${startDay ? Prisma.sql`AND date>=${startDay}` : Prisma.empty} ORDER BY date,"skillId",dataset`),
        tx.$queryRaw<TrendSummary[]>(
          Prisma.sql`${base} SELECT dataset,avg(rating)::float8 AS average,count(DISTINCT "feedbackId")::int AS "reviewCount",count(*)::int AS "observationCount" FROM datasets ${o.from ? Prisma.sql`WHERE submitted>=${o.from}` : Prisma.empty} GROUP BY dataset`,
        ),
      ]);
      result.points = points;
      result.summaries = ["SELECTED", "ALL_RECEIVED", "APPROVED_ONLY"].map(
        (dataset) =>
          summaries.find((r) => r.dataset === dataset) ?? {
            dataset,
            average: null,
            reviewCount: 0,
            observationCount: 0,
          },
      );
      if (o.aggregation === "INDIVIDUAL") {
        const scope = trendCursorScope(actor, o, selected);
        let cursor:
          | undefined
          | { time: string; id: string; skill: string; scope: string };
        if (o.cursor) {
          try {
            cursor = JSON.parse(Buffer.from(o.cursor, "base64url").toString());
            if (
              !input.before ||
              !cursor ||
              cursor.scope !== scope ||
              !Number.isFinite(Date.parse(cursor.time)) ||
              !isUUID(cursor.id) ||
              !isUUID(cursor.skill)
            )
              throw Error();
          } catch {
            throw new BadRequestException(
              "Invalid trend cursor; reuse the returned time bounds and filters",
            );
          }
        }
        const rows = await tx.$queryRaw<
          (TrendReviewPoint & { cursorTime: string })[]
        >(Prisma.sql`${base} SELECT "feedbackId","skillId",submitted AS "submittedAt",to_char(timezone('UTC',submitted),'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorTime",rating,status,
    ARRAY(SELECT f."matchId" FROM "Feedback" f WHERE f.id=o."feedbackId" AND f."matchId" IS NOT NULL UNION SELECT fm."matchId" FROM "FeedbackMatch" fm WHERE fm."feedbackId"=o."feedbackId") AS "matchIds"
    FROM observations o WHERE ${o.compareApprovedVsAll ? Prisma.sql`true` : Prisma.sql`status=ANY(${o.statuses}::text[])`}
    ${o.from ? Prisma.sql`AND submitted>=${o.from}` : Prisma.empty}
    ${cursor ? Prisma.sql`AND (submitted,"feedbackId","skillId")>(${cursor.time}::timestamptz,${cursor.id}::uuid,${cursor.skill}::uuid)` : Prisma.empty}
    ORDER BY submitted,"feedbackId","skillId" LIMIT ${o.limit + 1}`);
        result.reviews = rows.slice(0, o.limit);
        const last = rows.slice(0, o.limit).at(-1);
        if (rows.length > o.limit && last)
          result.nextCursor = Buffer.from(
            JSON.stringify({
              time: last.cursorTime,
              id: last.feedbackId,
              skill: last.skillId,
              scope,
            }),
          ).toString("base64url");
      }
      return result;
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      timeout: 30000,
    },
  );
}
