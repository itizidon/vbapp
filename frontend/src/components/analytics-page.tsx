"use client";
import { useState, useMemo, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { AiCoach } from "./ai-coach";
import { PerformanceProfile } from "./performance-profile";
import { AnalyticsChart } from "./analytics-chart";
import { RatingHistoryChart } from "./rating-history-chart";
import { gql } from "@/lib/api";
import {
  ANALYTICS_RANGES,
  analyticsBounds,
  type AnalyticsRange,
  displayFeedbackTime,
  displayDay,
  dayTimestamp,
} from "@/lib/analytics";
import {
  TRENDS_QUERY,
  DEFAULT_TRENDS_SETTINGS,
  sourceLabel,
  skillLabel,
  type FeedbackSource,
  type TrendsData,
} from "@/lib/performance-trends";
import { SKILL_ACCENTS } from "@/lib/skill-radar";
import { Button } from "./ui/button";
import { LoadingSkeleton, ErrorState } from "./common";
type Tab = "overview" | "trends" | "coach";
function usePreview(metric = "SKILL_RATINGS", period = "1M") {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return useQuery({
    queryKey: ["performance-trends-preview", metric, period, timeZone],
    queryFn: () =>
      gql<{ myPerformanceTrends: TrendsData }>(TRENDS_QUERY, {
        filters: { metric, period, timeZone, feedbackSource: "ALL_RECEIVED" },
      }),
  });
}
function Overview({ onTrends }: { onTrends: () => void }) {
  const preview = usePreview(),
    record = usePreview("WIN_RATE", "ALL"),
    data = preview.data?.myPerformanceTrends,
    summary = data?.summaries.find((s) => s.dataset === "SELECTED"),
    wins = record.data?.myPerformanceTrends.wins.reduce(
      (s, p) => s + p.wins,
      0,
    ),
    losses = record.data?.myPerformanceTrends.wins.reduce(
      (s, p) => s + p.losses,
      0,
    );
  return (
    <section className="panel space-y-4" aria-label="Recent performance">
      <div className="flex flex-wrap justify-between gap-3">
        <div>
          <h2>Recent performance</h2>
          <p className="subtle text-sm">
            Raw received feedback · Past month · All Received
          </p>
        </div>
        <Button onClick={onTrends}>View Detailed Trends</Button>
      </div>
      {preview.error ? (
        <ErrorState error={preview.error} retry={() => preview.refetch()} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-muted p-4">
            <p className="subtle">Feedback received this month</p>
            <strong className="text-2xl">{summary?.reviewCount ?? "—"}</strong>
          </div>
          <div className="rounded-xl bg-muted p-4">
            <p className="subtle">Average received rating</p>
            <strong className="text-2xl">
              {summary?.average == null
                ? "—"
                : `${summary.average.toFixed(2)} / 5`}
            </strong>
          </div>
          <div className="rounded-xl bg-muted p-4">
            <p className="subtle">Career match record</p>
            <strong className="text-2xl">
              {wins == null || losses == null ? "—" : `${wins}W · ${losses}L`}
            </strong>
            {record.error && <p role="alert">Match record unavailable.</p>}
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-4 text-sm">
        {[...new Set(data?.points.map((p) => p.date) ?? [])]
          .slice(-3)
          .map((date) => (
            <p key={date}>
              {displayDay(dayTimestamp(date))}:{" "}
              {data!.points
                .filter((p) => p.date === date)
                .reduce((s, p) => s + p.count, 0)}{" "}
              rating observations
            </p>
          ))}
      </div>
      <p className="subtle text-sm">
        The profile above uses official internal ratings or self-assessment.
        Received feedback is a separate exploratory dataset.
      </p>
    </section>
  );
}
export function AnalyticsPage() {
  const params = useSearchParams(),
    router = useRouter();
  const value = params.get("tab"),
    tab: Tab = value === "trends" || value === "coach" ? value : "overview";
  const [coachVisited, setCoachVisited] = useState(tab === "coach");
  useEffect(() => {
    if (tab === "coach") setCoachVisited(true);
  }, [tab]);
  const [focusSkill, setFocusSkill] = useState<string | null>(null);
  function navigate(next: Tab) {
    const q = new URLSearchParams(params.toString());
    q.set("tab", next);
    router.push(`/analytics?${q}`, { scroll: false });
  }
  return (
    <div className="min-w-0 space-y-5">
      <nav
        role="tablist"
        aria-label="Analytics sections"
        className="flex min-w-0 gap-1 rounded-2xl border border-border bg-card p-1"
      >
        {(["overview", "trends", "coach"] as const).map((t, i) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`analytics-tab-${t}`}
            aria-controls={`analytics-panel-${t}`}
            aria-selected={tab === t}
            tabIndex={tab === t ? 0 : -1}
            className={`min-h-11 min-w-0 flex-1 rounded-xl px-2 text-sm font-semibold ${tab === t ? "bg-primary text-white dark:text-slate-950" : "hover:bg-muted"}`}
            onClick={() => navigate(t)}
            onKeyDown={(e) => {
              if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
                e.preventDefault();
                const j =
                  e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? 2
                      : (i + (e.key === "ArrowRight" ? 1 : 2)) % 3;
                const next = (["overview", "trends", "coach"] as const)[j];
                navigate(next);
                document.getElementById(`analytics-tab-${next}`)?.focus();
              }
            }}
          >
            {t === "coach"
              ? "AI Coach"
              : t === "overview"
                ? "Overview"
                : "Trends"}
          </button>
        ))}
      </nav>
      <div
        id="analytics-panel-overview"
        role="tabpanel"
        aria-labelledby="analytics-tab-overview"
        hidden={tab !== "overview"}
      >
        {tab === "overview" && (
          <div className="space-y-5">
            <PerformanceProfile
              onSkillSelect={(id) => {
                setFocusSkill(id);
                navigate("trends");
              }}
            />
            <Overview onTrends={() => navigate("trends")} />
          </div>
        )}
      </div>
      <div
        id="analytics-panel-trends"
        role="tabpanel"
        aria-labelledby="analytics-tab-trends"
        hidden={tab !== "trends"}
      >
        {tab === "trends" && <Trends initialSkill={focusSkill} />}
      </div>
      <div
        id="analytics-panel-coach"
        role="tabpanel"
        aria-labelledby="analytics-tab-coach"
        hidden={tab !== "coach"}
      >
        {(tab === "coach" || coachVisited) && <AiCoach />}
      </div>
    </div>
  );
}
export function Trends({ initialSkill }: { initialSkill?: string | null }) {
  const [metric, setMetric] = useState<string>(DEFAULT_TRENDS_SETTINGS.metric),
    [range, setRange] = useState<AnalyticsRange>("1M"),
    [source, setSource] = useState<FeedbackSource>("ALL_RECEIVED"),
    [statuses, setStatuses] = useState(["PUBLISHED", "PENDING", "REJECTED"]),
    [selected, setSelected] = useState<string[] | null>(
      initialSkill ? [initialSkill] : null,
    ),
    [display, setDisplay] = useState("DAILY_AVERAGE"),
    [compare, setCompare] = useState(false),
    [filtersOpen, setFiltersOpen] = useState(false),
    [historyMode, setHistoryMode] = useState<"internal" | "self">("internal"),
    [historySkill, setHistorySkill] = useState(""),
    [knownCategories, setKnownCategories] = useState<TrendsData["categories"]>(
      [],
    ),
    [historyOpen, setHistoryOpen] = useState(false);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
    bounds = useMemo(() => analyticsBounds(range), [range, timeZone]),
    win = metric === "WIN_RATE",
    individual = !win && display === "INDIVIDUAL",
    rolling = display.startsWith("ROLLING"),
    aggregation = rolling ? "ROLLING_AVERAGE" : win ? "DAILY_AVERAGE" : display;
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = matchMedia("(min-width: 768px)");
    setFiltersOpen(mq.matches);
    const listen = () => setFiltersOpen(mq.matches);
    mq.addEventListener("change", listen);
    return () => mq.removeEventListener("change", listen);
  }, []);
  const filters = {
    metric,
    period: range,
    ...bounds,
    timeZone,
    feedbackSource: source,
    feedbackStatuses: statuses,
    ...(selected ? { skillCategories: selected } : {}),
    aggregation,
    rollingDays: display === "ROLLING_30" ? 30 : 7,
    compareApprovedVsAll: !win && compare,
  };
  const query = useInfiniteQuery({
    queryKey: ["performance-trends", filters],
    initialPageParam: null as null | {
      cursor: string;
      before: string;
      from: string | null;
    },
    queryFn: ({ pageParam, signal }) =>
      gql<{ myPerformanceTrends: TrendsData }>(
        TRENDS_QUERY,
        { filters: { ...filters, ...pageParam } },
        signal,
      ),
    getNextPageParam: (page) =>
      page.myPerformanceTrends.nextCursor
        ? {
            cursor: page.myPerformanceTrends.nextCursor,
            before: page.myPerformanceTrends.before,
            from: page.myPerformanceTrends.from,
          }
        : undefined,
    staleTime: 0,
  });
  const data = query.data?.pages[0]?.myPerformanceTrends;
  const categories = data?.categories ?? knownCategories;
  const chosen = useMemo(
    () =>
      categories.filter((c) => selected === null || selected.includes(c.id)),
    [categories, selected],
  );
  const reviews = useMemo(
    () => [
      ...new Map(
        query.data?.pages
          .flatMap((p) => p.myPerformanceTrends.reviews)
          .map((r) => [`${r.feedbackId}:${r.skillId}`, r]) ?? [],
      ).values(),
    ],
    [query.data],
  );
  const summary = data?.summaries.find((s) => s.dataset === "SELECTED"),
    wins = data?.wins.reduce((s, p) => s + p.wins, 0) ?? 0,
    losses = data?.wins.reduce((s, p) => s + p.losses, 0) ?? 0,
    ties = data?.wins.reduce((s, p) => s + p.ties, 0) ?? 0,
    scored = wins + losses;
  useEffect(() => {
    if (data) setKnownCategories(data.categories);
  }, [data]);
  const empty = win
    ? !data?.wins.some((p) => p.winRate !== null)
    : individual
      ? !reviews.length
      : !data?.points.length;
  const emptyLabel = win
    ? ties
      ? "No decisive scored matches are available for this period."
      : "No scored matches are available for this period."
    : !chosen.length
      ? "Choose at least one skill category."
      : source === "APPROVED_ONLY"
        ? "No approved feedback is available for this period."
        : chosen.length === 1
          ? `No ${skillLabel(chosen[0])} ratings received during this period.`
          : "No feedback received during this period.";
  const historyCategory =
    categories.find((c) => c.id === historySkill) ?? categories[0];
  return (
    <section
      className="panel min-w-0 space-y-5"
      aria-label="Performance trends"
    >
      <header>
        <h1 className="text-2xl font-bold">Trends</h1>
        <p className="subtle text-sm">
          Explore your game. Feedback charts show raw received ratings, separate
          from official player ratings.
        </p>
      </header>
      <label className="field max-w-sm">
        What do you want to track?
        <select
          value={metric}
          onChange={(e) => {
            setMetric(e.target.value);
            if (e.target.value === "WIN_RATE" && display === "INDIVIDUAL")
              setDisplay("DAILY_AVERAGE");
          }}
        >
          <option value="SKILL_RATINGS">Skill Ratings</option>
          <option value="WIN_RATE">Win Rate</option>
        </select>
      </label>
      <div
        role="group"
        aria-label="Time range"
        className="flex max-w-full gap-1 overflow-x-auto pb-1"
      >
        {ANALYTICS_RANGES.map((r) => (
          <Button
            key={r.id}
            variant={range === r.id ? "default" : "ghost"}
            className="shrink-0 px-3"
            aria-label={r.name}
            aria-pressed={range === r.id}
            onClick={() => setRange(r.id)}
          >
            {r.label}
          </Button>
        ))}
      </div>
      <details
        open={filtersOpen}
        onToggle={(e) => setFiltersOpen(e.currentTarget.open)}
        className="rounded-xl border border-border p-3"
      >
        <summary className="min-h-8 cursor-pointer font-semibold">
          Filters &amp; display
        </summary>
        <div className="mt-3 space-y-4">
          {!win && (
            <>
              <fieldset>
                <legend className="mb-2 font-semibold">Feedback Data</legend>
                <div className="grid grid-cols-3 gap-1">
                  {(["ALL_RECEIVED", "APPROVED_ONLY", "CUSTOM"] as const).map(
                    (s) => (
                      <Button
                        key={s}
                        variant={source === s ? "default" : "outline"}
                        className="min-w-0 whitespace-normal px-1 text-xs sm:text-sm"
                        aria-pressed={source === s}
                        onClick={() => setSource(s)}
                      >
                        {sourceLabel(s)}
                      </Button>
                    ),
                  )}
                </div>
                {source === "CUSTOM" && (
                  <div
                    className="mt-3 flex flex-wrap gap-4"
                    role="group"
                    aria-label="Feedback statuses"
                  >
                    {[
                      ["PUBLISHED", "Approved"],
                      ["PENDING", "Pending"],
                      ["REJECTED", "Rejected"],
                    ].map(([s, label]) => (
                      <label
                        key={s}
                        className="flex min-h-11 items-center gap-2"
                      >
                        <input
                          type="checkbox"
                          checked={statuses.includes(s)}
                          onChange={() =>
                            setStatuses((old) =>
                              old.includes(s)
                                ? old.filter((x) => x !== s)
                                : [...old, s],
                            )
                          }
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                )}
              </fieldset>
              <p className="subtle text-sm">
                All Received includes feedback you can privately view, even if
                it has not been approved. Only eligible approved feedback
                contributes to official player ratings. Assigned drafts remain
                private until reviewer approval. Existing numerical privacy
                permissions and moderation restrictions still apply.
              </p>
              <fieldset>
                <legend className="mb-2 font-semibold">Skill categories</legend>
                <div className="flex flex-wrap gap-2">
                  {categories.map((c) => {
                    const active = chosen.some((x) => x.id === c.id);
                    return (
                      <button
                        type="button"
                        key={c.id}
                        aria-pressed={active}
                        disabled={compare && !active && chosen.length >= 2}
                        className={`flex min-h-11 items-center gap-2 rounded-full border px-3 text-sm disabled:opacity-40 ${active ? "border-primary bg-accent" : "border-border"}`}
                        onClick={() =>
                          setSelected((old) => {
                            const current = old ?? categories.map((c) => c.id);
                            return current.includes(c.id)
                              ? current.filter((id) => id !== c.id)
                              : [...current, c.id];
                          })
                        }
                      >
                        <span
                          aria-hidden="true"
                          className="size-2 rounded-full"
                          style={{ background: SKILL_ACCENTS[c.slug] }}
                        />
                        {skillLabel(c)}
                        {active ? " ✓" : ""}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={compare}
                  disabled={
                    !compare && (chosen.length < 1 || chosen.length > 2)
                  }
                  onChange={(e) => setCompare(e.target.checked)}
                />
                Compare All Received vs Approved
              </label>
              <p className="subtle text-xs">
                Choose one or two skills for comparison. Solid lines/circles
                show All Received; dashed lines/diamonds show Approved Only.
                Turn comparison off to add more skills.
              </p>
            </>
          )}
          <label className="field max-w-sm">
            {win ? "Win-rate display" : "Display"}
            <select
              value={display}
              onChange={(e) => setDisplay(e.target.value)}
            >
              <option value="DAILY_AVERAGE">
                {win ? "Daily win rate" : "Daily Average"}
              </option>
              {!win && <option value="INDIVIDUAL">Individual Reviews</option>}
              <option value="ROLLING_7">7-day Rolling Average</option>
              <option value="ROLLING_30">30-day Rolling Average</option>
            </select>
          </label>
        </div>
      </details>
      <p className="text-sm font-semibold">
        {win
          ? "Match results"
          : `Raw received feedback · ${compare ? "All Received vs Approved" : sourceLabel(source)}`}{" "}
        <span className="subtle font-normal">· {timeZone}</span>
      </p>
      <div
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
        aria-label="Trend summary"
      >
        {(win
          ? [
              [
                "Win rate",
                scored ? `${((100 * wins) / scored).toFixed(1)}%` : "—",
              ],
              ["Wins", wins],
              ["Losses", losses],
              ["Decisive scored matches", scored],
            ]
          : [
              [
                "Average selected rating",
                summary?.average == null
                  ? "—"
                  : `${summary.average.toFixed(2)} / 5`,
              ],
              [
                source === "APPROVED_ONLY"
                  ? "Approved reviews"
                  : "Reviews received",
                summary?.reviewCount ?? 0,
              ],
              ["Rating observations", summary?.observationCount ?? 0],
              ["Selected skills", chosen.length],
            ]
        ).map(([label, value]) => (
          <div className="min-w-0 rounded-xl bg-muted p-3" key={label}>
            <p className="subtle text-xs">{label}</p>
            <p className="mt-1 break-words text-xl font-bold">
              {query.isPending || query.error ? "—" : value}
            </p>
          </div>
        ))}
      </div>
      {compare && !win && data && (
        <div
          className="flex flex-wrap gap-4 text-sm"
          aria-label="Comparison summary"
        >
          {["ALL_RECEIVED", "APPROVED_ONLY"].map((dataset) => {
            const s = data.summaries.find((s) => s.dataset === dataset);
            return (
              <p key={dataset}>
                {dataset === "ALL_RECEIVED" ? "All Received" : "Approved Only"}:{" "}
                {s?.average == null
                  ? "Not rated"
                  : `${s.average.toFixed(2)} / 5`}{" "}
                ({s?.reviewCount ?? 0} reviews)
              </p>
            );
          })}
        </div>
      )}
      {query.error ? (
        <ErrorState error={query.error} retry={() => query.refetch()} />
      ) : query.isPending ? (
        <LoadingSkeleton />
      ) : empty ? (
        <div className="rounded-xl bg-muted p-6 text-center">
          <h2>{emptyLabel}</h2>
          <div className="mt-3 flex flex-wrap justify-center gap-3">
            <Button variant="outline" onClick={() => setRange("ALL")}>
              Expand to All time
            </Button>
            {!win && source !== "ALL_RECEIVED" && (
              <Button onClick={() => setSource("ALL_RECEIVED")}>
                Show All Received
              </Button>
            )}
          </div>
        </div>
      ) : (
        data && (
          <>
            <AnalyticsChart
              data={data}
              categories={chosen}
              individual={individual}
              compare={compare}
              reviews={reviews}
              win={win}
            />
            {individual && (
              <>
                <p className="subtle text-sm">
                  Showing {reviews.length} of{" "}
                  {compare
                    ? data.summaries.find((s) => s.dataset === "ALL_RECEIVED")
                        ?.observationCount
                    : summary?.observationCount}{" "}
                  rating observations. Individual points are not connected.
                </p>
                {query.hasNextPage && (
                  <Button
                    disabled={query.isFetchingNextPage}
                    onClick={() => query.fetchNextPage()}
                  >
                    {query.isFetchingNextPage
                      ? "Loading more observations…"
                      : "Load more observations"}
                  </Button>
                )}
              </>
            )}
            <details>
              <summary className="min-h-11 cursor-pointer font-semibold">
                View accessible chart data
              </summary>
              <div className="max-h-80 overflow-auto">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">
                    {win
                      ? "Win rate"
                      : `Raw received ratings · ${sourceLabel(source)}`}
                  </caption>
                  <thead>
                    <tr>
                      <th className="p-2">Date</th>
                      <th className="p-2">
                        {win ? "Results" : "Category / dataset"}
                      </th>
                      <th className="p-2">{win ? "Win rate" : "Rating"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {win
                      ? data.wins.map((p) => (
                          <tr key={p.date}>
                            <td className="p-2">{p.date}</td>
                            <td className="p-2">
                              {p.wins}W / {p.losses}L · {p.ties} ties ·{" "}
                              {p.scoredMatches} decisive games
                            </td>
                            <td className="p-2">
                              {p.winRate == null
                                ? "—"
                                : `${p.winRate.toFixed(1)}%`}
                            </td>
                          </tr>
                        ))
                      : individual
                        ? reviews.map((r) => (
                            <tr key={`${r.feedbackId}:${r.skillId}`}>
                              <td className="p-2">
                                {displayFeedbackTime(
                                  Date.parse(r.submittedAt),
                                  timeZone,
                                )}
                              </td>
                              <td className="p-2">
                                {skillLabel(
                                  categories.find((c) => c.id === r.skillId)!,
                                )}{" "}
                                · {r.status.toLowerCase()} ·{" "}
                                {r.matchIds.length
                                  ? "Match feedback"
                                  : "General feedback"}{" "}
                                ·{" "}
                                <Link
                                  className="underline"
                                  href={`/feedback/${r.feedbackId}`}
                                >
                                  View review
                                </Link>
                              </td>
                              <td className="p-2">{r.rating.toFixed(1)}</td>
                            </tr>
                          ))
                        : data.points.map((p) => (
                            <tr key={`${p.date}:${p.skillId}:${p.dataset}`}>
                              <td className="p-2">{p.date}</td>
                              <td className="p-2">
                                {skillLabel(
                                  categories.find((c) => c.id === p.skillId)!,
                                )}{" "}
                                ·{" "}
                                {p.dataset === "SELECTED"
                                  ? sourceLabel(source)
                                  : p.dataset === "ALL_RECEIVED"
                                    ? "All Received"
                                    : "Approved Only"}
                              </td>
                              <td className="p-2">
                                {p.average.toFixed(2)} / 5 ({p.count}{" "}
                                observations that day)
                              </td>
                            </tr>
                          ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )
      )}
      {win && (
        <p className="subtle text-xs">
          Confirmed participation and completed, fully scored games only. {ties}{" "}
          ties excluded from the win-rate denominator. Missing days are not
          losses; rolling rates use actual wins and losses.
        </p>
      )}
      {!win && (
        <p className="subtle text-xs">
          Each skill rating is one observation, including general and guest
          feedback with numerical permission. A combined multi-match review
          counts once per skill. Missing days are never zero ratings. Chart
          filters do not authorize AI processing.
        </p>
      )}
      {!win && categories.length > 0 && (
        <details onToggle={(e) => setHistoryOpen(e.currentTarget.open)}>
          <summary className="min-h-11 cursor-pointer font-semibold">
            Official rating and self-assessment history
          </summary>
          <div className="space-y-3">
            <p className="subtle text-sm">
              Separate from raw feedback. These histories retain their
              established rating and approval rules.
            </p>
            <label className="field max-w-sm">
              History category
              <select
                value={historyCategory?.id ?? ""}
                onChange={(e) => setHistorySkill(e.target.value)}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {skillLabel(c)}
                  </option>
                ))}
              </select>
            </label>
            <div
              role="group"
              aria-label="History source"
              className="flex gap-2"
            >
              {(["internal", "self"] as const).map((mode) => (
                <Button
                  key={mode}
                  variant={mode === historyMode ? "default" : "outline"}
                  aria-pressed={mode === historyMode}
                  onClick={() => setHistoryMode(mode)}
                >
                  {mode === "internal" ? "Internal rating" : "Self-assessment"}
                </Button>
              ))}
            </div>
            {historyOpen && historyCategory && (
              <RatingHistoryChart
                skillId={historyCategory.id}
                name={skillLabel(historyCategory)}
                mode={historyMode}
                from={data?.from ?? bounds.from}
                before={data?.before ?? bounds.before}
                timeZone={timeZone}
              />
            )}
          </div>
        </details>
      )}
    </section>
  );
}
