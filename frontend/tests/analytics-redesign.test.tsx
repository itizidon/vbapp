import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AnalyticsPage, Trends } from "../src/components/analytics-page";
import {
  DEFAULT_TRENDS_SETTINGS,
  gapRows,
} from "../src/lib/performance-trends";
vi.mock("next/navigation", async () => import("./browser-harness/navigation"));
vi.mock("../src/components/performance-profile", () => ({
  PerformanceProfile: () => <h2>Official rating radar</h2>,
}));
vi.mock("../src/components/ai-coach", () => ({
  AiCoach: () => (
    <section aria-label="Existing AI Coach">
      <input aria-label="Coach draft" />
    </section>
  ),
}));
vi.mock("../src/components/rating-history-chart", () => ({
  RatingHistoryChart: () => <p>Original rating history</p>,
}));
vi.mock("../src/components/analytics-chart", () => ({
  AnalyticsChart: ({ individual, win }: any) => (
    <div
      data-testid="trend-chart"
      data-individual={String(individual)}
      data-win={String(win)}
    />
  ),
}));
const categories = ["attack", "defense", "passing", "setting", "serving"].map(
  (slug) => ({ id: slug, name: slug[0].toUpperCase() + slug.slice(1), slug }),
);
function setup(tab = "trends") {
  window.history.replaceState(
    null,
    "",
    tab ? `/analytics?tab=${tab}` : "/analytics",
  );
  const fetcher = vi.fn(async (_u, options) => {
    const { variables } = JSON.parse(options.body),
      f = variables.filters,
      count =
        f.feedbackSource === "APPROVED_ONLY"
          ? 1
          : f.feedbackSource === "CUSTOM"
            ? f.feedbackStatuses.length
            : 3;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          myPerformanceTrends: {
            categories,
            points: count
              ? [
                  {
                    date: "2026-11-10",
                    skillId: "passing",
                    dataset: "SELECTED",
                    average: 4,
                    count,
                  },
                ]
              : [],
            summaries: [
              {
                dataset: "SELECTED",
                average: count ? 4 : null,
                reviewCount: count,
                observationCount: count,
              },
              {
                dataset: "ALL_RECEIVED",
                average: 4,
                reviewCount: 3,
                observationCount: 3,
              },
            ],
            reviews:
              f.aggregation === "INDIVIDUAL"
                ? [
                    {
                      feedbackId: f.cursor ? "older" : "review",
                      skillId: "passing",
                      submittedAt: "2026-11-10T12:00:00Z",
                      rating: 4,
                      status: "PENDING",
                      matchIds: [],
                    },
                  ]
                : [],
            wins: [
              {
                date: "2026-11-10",
                wins: 2,
                losses: 1,
                ties: 1,
                scoredMatches: 3,
                winRate: 66.67,
              },
            ],
            nextCursor:
              f.aggregation === "INDIVIDUAL" && !f.cursor ? "next" : null,
            from: f.from ?? null,
            before: f.before ?? "2026-12-06T12:00:00Z",
            timeZone: f.timeZone,
            feedbackSource: f.feedbackSource,
          },
        },
      }),
    };
  });
  vi.stubGlobal("fetch", fetcher);
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <AnalyticsPage />
    </QueryClientProvider>,
  );
  return fetcher;
}
const inputs = (fetcher: ReturnType<typeof setup>) =>
  fetcher.mock.calls.map((c) => JSON.parse(c[1].body).variables.filters);
async function loaded() {
  await screen.findByRole("button", { name: "Passing ✓" });
}
function expandFilters() {
  const summary = screen.getByText("Filters & display");
  if (!summary.closest("details")!.open) fireEvent.click(summary);
}
beforeEach(() =>
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })),
);
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});
it("uses URL tabs, Overview by default, direct Trends, and preserves the existing coach draft across navigation", async () => {
  setup("");
  expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await screen.findByText("Official rating radar");
  fireEvent.click(screen.getByRole("button", { name: "View Detailed Trends" }));
  await loaded();
  expect(location.search).toBe("?tab=trends");
  fireEvent.click(screen.getByRole("tab", { name: "AI Coach" }));
  fireEvent.change(screen.getByLabelText("Coach draft"), {
    target: { value: "Keep this question" },
  });
  fireEvent.click(screen.getByRole("tab", { name: "Trends" }));
  fireEvent.click(screen.getByRole("tab", { name: "AI Coach" }));
  expect(screen.getByLabelText("Coach draft")).toHaveValue(
    "Keep this question",
  );
  window.history.replaceState(null, "", "/analytics?tab=trends");
  fireEvent(window, new PopStateEvent("popstate"));
  expect(screen.getByRole("tab", { name: "Trends" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});
it("defaults every skill, All Received, one month and daily averages without an AI request", async () => {
  const fetcher = setup();
  await loaded();
  expect(DEFAULT_TRENDS_SETTINGS.feedbackSource).toBe("ALL_RECEIVED");
  expect(inputs(fetcher)[0]).toMatchObject({
    metric: "SKILL_RATINGS",
    period: "1M",
    feedbackSource: "ALL_RECEIVED",
    aggregation: "DAILY_AVERAGE",
  });
  expect(inputs(fetcher)[0].skillCategories).toBeUndefined();
  expect(screen.getByRole("button", { name: "1 month" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expandFilters();
  expect(screen.getByRole("button", { name: "All Received" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(
    categories.every(
      (c) =>
        screen
          .getByRole("button", {
            name: `${c.slug === "attack" ? "Attacking" : c.name} ✓`,
          })
          .getAttribute("aria-pressed") === "true",
    ),
  ).toBe(true);
  expect(
    fetcher.mock.calls.every((c) =>
      JSON.parse(c[1].body).query.includes("PerformanceTrends"),
    ),
  ).toBe(true);
});
it("supports Approved Only and reveals status controls only for Custom", async () => {
  const fetcher = setup();
  await loaded();
  expandFilters();
  expect(
    screen.queryByRole("checkbox", { name: "Pending" }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Approved Only" }));
  await vi.waitFor(() =>
    expect(inputs(fetcher).at(-1).feedbackSource).toBe("APPROVED_ONLY"),
  );
  expect(screen.getByText("Approved reviews")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Custom" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Rejected" }));
  await vi.waitFor(() =>
    expect(inputs(fetcher).at(-1).feedbackStatuses).toEqual([
      "PUBLISHED",
      "PENDING",
    ]),
  );
});
it("allows all five skills without a comparison control or request", async () => {
  const fetcher = setup();
  await loaded();
  expandFilters();
  expect(
    screen.queryByRole("checkbox", {
      name: "Compare All Received vs Approved",
    }),
  ).not.toBeInTheDocument();
  for (const name of ["Attacking", "Defense", "Passing"])
    fireEvent.click(screen.getByRole("button", { name: `${name} ✓` }));
  await vi.waitFor(() =>
    expect(inputs(fetcher).at(-1).skillCategories).toEqual([
      "setting",
      "serving",
    ]),
  );
  for (const name of ["Attacking", "Defense", "Passing"]) {
    const button = screen.getByRole("button", { name });
    expect(button).toBeEnabled();
    fireEvent.click(button);
  }
  await vi.waitFor(() =>
    expect(inputs(fetcher).at(-1).skillCategories).toHaveLength(5),
  );
  expect(
    inputs(fetcher).every((input) => !("compareApprovedVsAll" in input)),
  ).toBe(true);
  expect(screen.queryByLabelText("Comparison summary")).not.toBeInTheDocument();
});
it("offers individual points with explicit paging and a detail link", async () => {
  const fetcher = setup();
  await loaded();
  expandFilters();
  fireEvent.change(screen.getByLabelText("Display"), {
    target: { value: "INDIVIDUAL" },
  });
  await screen.findByRole("button", { name: "Load more observations" });
  expect(screen.getByTestId("trend-chart")).toHaveAttribute(
    "data-individual",
    "true",
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Load more observations" }),
  );
  await vi.waitFor(() => expect(inputs(fetcher).at(-1).cursor).toBe("next"));
  fireEvent.click(screen.getByText("View accessible chart data"));
  await vi.waitFor(() =>
    expect(screen.getAllByRole("link", { name: "View review" })).toHaveLength(
      2,
    ),
  );
  expect(screen.getAllByRole("link", { name: "View review" })).toHaveLength(2);
});
it("hides all feedback controls for win rate and retains daily or rolling win rates", async () => {
  const fetcher = setup();
  await loaded();
  fireEvent.change(screen.getByLabelText("What do you want to track?"), {
    target: { value: "WIN_RATE" },
  });
  await vi.waitFor(() =>
    expect(inputs(fetcher).at(-1).metric).toBe("WIN_RATE"),
  );
  expandFilters();
  expect(screen.queryByText("Feedback Data")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("option", { name: "Individual Reviews" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("checkbox", {
      name: "Compare All Received vs Approved",
    }),
  ).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Win-rate display"), {
    target: { value: "ROLLING_30" },
  });
  await vi.waitFor(() =>
    expect(inputs(fetcher).at(-1)).toMatchObject({
      rollingDays: 30,
      aggregation: "ROLLING_AVERAGE",
    }),
  );
});
it("uses real rolling settings and range changes and keeps advanced official history lazy", async () => {
  const fetcher = setup();
  await loaded();
  expect(screen.queryByText("Original rating history")).not.toBeInTheDocument();
  expandFilters();
  fireEvent.change(screen.getByLabelText("Display"), {
    target: { value: "ROLLING_7" },
  });
  await vi.waitFor(() =>
    expect(inputs(fetcher).at(-1).aggregation).toBe("ROLLING_AVERAGE"),
  );
  fireEvent.click(screen.getByRole("button", { name: "All time" }));
  await vi.waitFor(() => expect(inputs(fetcher).at(-1).period).toBe("ALL"));
  expect(inputs(fetcher).at(-1).from).toBeNull();
  fireEvent.click(
    screen.getByText("Official rating and self-assessment history"),
  );
  await screen.findByText("Original rating history");
});
it("inserts missing values across gaps without introducing zeros", () => {
  expect(
    gapRows([
      { timestamp: 0, value: 5 },
      { timestamp: 3 * 86400000, value: 3 },
    ]),
  ).toEqual([
    { timestamp: 0, value: 5 },
    { timestamp: 86400000 },
    { timestamp: 3 * 86400000, value: 3 },
  ]);
});

it("ignores a late response from a superseded source filter", async () => {
  let finish!: (value: any) => void;
  const response = (count: number) => ({
    ok: true,
    status: 200,
    json: async () => ({
      data: {
        myPerformanceTrends: {
          categories,
          points: [],
          reviews: [],
          wins: [],
          nextCursor: null,
          from: null,
          before: "2026-12-06T12:00:00Z",
          timeZone: "UTC",
          feedbackSource: "APPROVED_ONLY",
          summaries: [
            {
              dataset: "SELECTED",
              reviewCount: count,
              observationCount: count,
              average: 4,
            },
          ],
        },
      },
    }),
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url, options) => {
      const source = JSON.parse(options.body).variables.filters.feedbackSource;
      return source === "ALL_RECEIVED"
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : response(1);
    }),
  );
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <Trends />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Approved Only" }));
  await vi.waitFor(() =>
    expect(
      within(screen.getByText("Approved reviews").parentElement!).getByText(
        "1",
      ),
    ).toBeVisible(),
  );
  await act(async () => finish(response(9)));
  expect(
    within(screen.getByText("Approved reviews").parentElement!).getByText("1"),
  ).toBeVisible();
  expect(
    within(screen.getByText("Approved reviews").parentElement!).queryByText(
      "9",
    ),
  ).not.toBeInTheDocument();
});
