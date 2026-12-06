"use client";
import { memo } from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  ScatterChart,
  Scatter,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
} from "recharts";
import { dayTimestamp, displayDay, displayFeedbackTime } from "@/lib/analytics";
import {
  gapRows,
  skillLabel,
  type TrendsData,
  type TrendReview,
  type TrendCategory,
} from "@/lib/performance-trends";
export const AnalyticsChart = memo(function AnalyticsChart({
  data,
  categories,
  individual = false,
  compare = false,
  reviews = [],
  win = false,
}: {
  data: TrendsData;
  categories: TrendCategory[];
  individual?: boolean;
  compare?: boolean;
  reviews?: TrendReview[];
  win?: boolean;
}) {
  const series = categories.flatMap((c) =>
    (compare ? ["ALL_RECEIVED", "APPROVED_ONLY"] : ["SELECTED"]).map(
      (dataset) => ({
        key: `${c.id}:${dataset}`,
        name: `${skillLabel(c)}${compare ? (dataset === "ALL_RECEIVED" ? " · All Received" : " · Approved Only") : ""}`,
        color: `var(--trend-${c.slug}, #2563eb)`,
        dataset,
        category: c,
      }),
    ),
  );
  const days = [
    ...new Set(
      win ? data.wins.map((p) => p.date) : data.points.map((p) => p.date),
    ),
  ].sort();
  const rows = gapRows(
    days.map((date) => {
      const row: Record<string, number | null> = {
        timestamp: dayTimestamp(date),
      };
      if (win) {
        const p = data.wins.find((p) => p.date === date)!;
        row.value = p.winRate;
        row.wins = p.wins;
        row.losses = p.losses;
        row.ties = p.ties;
        row.scoredMatches = p.scoredMatches;
        row.rateWins = p.rateWins ?? p.wins;
        row.rateLosses = p.rateLosses ?? p.losses;
      } else
        for (const s of series)
          row[s.key] =
            data.points.find(
              (p) =>
                p.date === date &&
                p.skillId === s.category.id &&
                p.dataset === s.dataset,
            )?.average ?? null;
      return row as { timestamp: number } & Record<string, number | null>;
    }),
  );
  const axis = (
    <>
      <CartesianGrid
        stroke="var(--border)"
        vertical={false}
        strokeDasharray="3 3"
      />
      <XAxis
        dataKey="timestamp"
        type="number"
        domain={["dataMin", "dataMax"]}
        tickFormatter={(t) =>
          individual
            ? new Date(t).toLocaleDateString(undefined, {
                timeZone: data.timeZone,
                month: "short",
                day: "numeric",
              })
            : displayDay(t)
        }
        minTickGap={35}
        tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
      />
      <YAxis
        dataKey={individual ? "rating" : undefined}
        type="number"
        domain={win ? [0, 100] : [0, 5]}
        ticks={win ? [0, 25, 50, 75, 100] : [0, 1, 2, 3, 4, 5]}
        width={42}
        tickFormatter={(v) => (win ? `${v}%` : String(v))}
        tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
      />
      <Legend wrapperStyle={{ fontSize: 12 }} />
    </>
  );
  const tooltip = (
    <Tooltip
      content={({ active, payload, label }) => {
        if (!active || !payload?.length) return null;
        const p = payload[0].payload;
        return (
          <div className="max-w-64 rounded-xl border border-border bg-card p-3 text-sm shadow-xl">
            <p className="font-semibold">
              {individual
                ? displayFeedbackTime(p.timestamp, data.timeZone)
                : displayDay(Number(label), true)}
            </p>
            {individual ? (
              <>
                <p>
                  {skillLabel(
                    categories.find((c) => c.id === p.skillId) ?? categories[0],
                  )}
                  : {p.rating.toFixed(1)} / 5
                </p>
                <p>
                  {p.status.toLowerCase()} ·{" "}
                  {p.matchIds.length
                    ? `${p.matchIds.length} match associations`
                    : "General feedback"}
                </p>
              </>
            ) : win ? (
              <>
                <p>
                  {p.wins} wins · {p.losses} losses · {p.ties} ties
                </p>
                <p>{p.scoredMatches} decisive scored matches that day</p>
                <p>
                  Rate based on {p.rateWins} wins / {p.rateLosses} losses.{" "}
                  {p.value == null
                    ? "No decisive result"
                    : `${Number(p.value).toFixed(1)}% win rate`}
                </p>
              </>
            ) : (
              payload.map((entry, i) => (
                <p key={i}>
                  {entry.name}:{" "}
                  {typeof entry.value === "number"
                    ? `${entry.value.toFixed(2)} / 5`
                    : "No observations"}
                </p>
              ))
            )}
          </div>
        );
      }}
    />
  );
  return (
    <div
      className="h-80 min-w-0 w-full sm:h-96"
      role="img"
      aria-label={
        win
          ? "Win rate trends"
          : individual
            ? "Individual received feedback scatter chart"
            : "Raw received feedback trends"
      }
    >
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        {individual ? (
          <ScatterChart
            accessibilityLayer
            margin={{ top: 15, right: 10, left: 0, bottom: 15 }}
          >
            {axis}
            {tooltip}
            {series.map((s) => (
              <Scatter
                key={s.key}
                name={s.name}
                fill={s.color}
                shape={s.dataset === "APPROVED_ONLY" ? "diamond" : "circle"}
                data={reviews
                  .filter(
                    (r) =>
                      r.skillId === s.category.id &&
                      (s.dataset !== "APPROVED_ONLY" ||
                        r.status === "PUBLISHED"),
                  )
                  .map((r) => ({ ...r, timestamp: Date.parse(r.submittedAt) }))}
                line={false}
                isAnimationActive={false}
              />
            ))}
          </ScatterChart>
        ) : (
          <LineChart
            data={rows}
            accessibilityLayer
            margin={{ top: 15, right: 10, left: 0, bottom: 15 }}
          >
            {axis}
            {tooltip}
            {win ? (
              <Line
                dataKey="value"
                name="Win rate"
                stroke="#16a34a"
                dot={{ r: 3 }}
                connectNulls={false}
                isAnimationActive={false}
              />
            ) : (
              series.map((s) => (
                <Line
                  key={s.key}
                  dataKey={s.key}
                  name={s.name}
                  stroke={s.color}
                  strokeWidth={2}
                  strokeDasharray={
                    s.dataset === "APPROVED_ONLY" ? "6 4" : undefined
                  }
                  dot={{ r: 3 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ))
            )}
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
});
