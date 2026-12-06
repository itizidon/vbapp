import { test, expect } from "@playwright/test";
const categories = ["attack", "defense", "passing", "setting", "serving"].map(
  (slug) => ({ id: slug, name: slug[0].toUpperCase() + slug.slice(1), slug }),
);
async function fixture(page: any) {
  const calls: any[] = [];
  await page.route("**/api/graphql", async (route: any) => {
    const { query, variables } = route.request().postDataJSON();
    calls.push({ query, variables });
    let data;
    if (query.includes("PerformanceTrends")) {
      const f = variables.filters,
        ids = f.skillCategories ?? categories.map((c) => c.id),
        chosen = categories.filter((c) => ids.includes(c.id)),
        datasets = f.compareApprovedVsAll
          ? ["ALL_RECEIVED", "APPROVED_ONLY"]
          : ["SELECTED"],
        count = f.feedbackSource === "APPROVED_ONLY" ? 1 : 3;
      data = {
        myPerformanceTrends: {
          categories,
          points: ["2026-11-10", "2026-11-13"].flatMap((date) =>
            chosen.flatMap((c) =>
              datasets.map((dataset) => ({
                date,
                skillId: c.id,
                dataset,
                average: dataset === "APPROVED_ONLY" ? 4.5 : 3.8,
                count,
              })),
            ),
          ),
          summaries: [
            {
              dataset: "SELECTED",
              average: 3.8,
              reviewCount: count,
              observationCount: count * ids.length,
            },
            {
              dataset: "ALL_RECEIVED",
              average: 3.8,
              reviewCount: 3,
              observationCount: 3 * ids.length,
            },
            {
              dataset: "APPROVED_ONLY",
              average: 4.5,
              reviewCount: 1,
              observationCount: ids.length,
            },
          ],
          reviews:
            f.aggregation === "INDIVIDUAL"
              ? chosen.map((c) => ({
                  feedbackId: f.cursor ? "older" : "review",
                  skillId: c.id,
                  submittedAt: "2026-11-10T12:00:00Z",
                  rating: 3.8,
                  status: "PENDING",
                  matchIds: [],
                }))
              : [],
          wins: [
            {
              date: "2026-11-10",
              wins: 2,
              losses: 1,
              ties: 1,
              scoredMatches: 3,
              rateWins: 2,
              rateLosses: 1,
              winRate: 66.7,
            },
          ],
          nextCursor:
            f.aggregation === "INDIVIDUAL" && !f.cursor ? "next" : null,
          from: f.from ?? null,
          before: f.before ?? "2026-12-06T12:00:00Z",
          timeZone: f.timeZone,
          feedbackSource: f.feedbackSource,
        },
      };
    } else if (query.includes("MyPerformanceSummary"))
      data = {
        myPerformanceSummary: {
          winRate: 66.7,
          currentStreak: 2,
          streakKind: "WIN",
          gamesPlayed: 4,
          averagePlayerRating: 3.5,
          ratedSkillCount: 5,
        },
      };
    else if (query.includes("SkillRadarProfile"))
      data = {
        skillRadarProfile: {
          asOf: null,
          skills: categories.map((c) => ({
            skillId: c.id,
            skillName: c.name,
            skillSlug: c.slug,
            selfRating: 3,
            internalRating: 3.5,
            averageFeedbackRating: 3.8,
            feedbackCount: 3,
          })),
        },
      };
    else if (query.includes("CoachProfile"))
      data = {
        myFeedbackAnalysisProfile: {
          state: "EMPTY",
          rebuildQueued: false,
          profile: null,
        },
      };
    else if (query.includes("CoachConversations"))
      data = { myAiCoachConversations: [] };
    else throw Error("Unexpected request " + query);
    await route.fulfill({ json: { data } });
  });
  return calls;
}
async function openFilters(page: any) {
  const summary = page.getByText("Filters & display", { exact: true });
  if (!(await summary.evaluate((s: any) => s.parentElement.open)))
    await summary.click();
}
test("defaults all skills and All Received, supports points and win rate, and fits the viewport", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const calls = await fixture(page);
  await page.goto("/tests/browser-harness/index.html?preview=analytics&tab=trends",{waitUntil:"domcontentloaded"});
  await expect(
    page.getByRole("tab", { name: "Trends", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("img", { name: "Raw received feedback trends" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "1 month" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(calls[0].variables.filters).toMatchObject({
    feedbackSource: "ALL_RECEIVED",
    period: "1M",
    aggregation: "DAILY_AVERAGE",
  });
  expect(calls.some((c) => c.query.includes("CoachProfile"))).toBe(false);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await openFilters(page);
  await expect(
    page.getByRole("button", { name: "Attacking ✓", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page
    .getByRole("button", { name: "Approved Only", exact: true })
    .click();
  await expect(
    page.getByText("Approved reviews", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Custom", exact: true }).click();
  await expect(
    page.getByRole("checkbox", { name: "Pending", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "All Received", exact: true }).click();
  await page.getByRole("combobox",{name:"Display",exact:true}).selectOption("INDIVIDUAL");
  await expect(page.locator(".recharts-scatter").first()).toBeVisible();
  await expect(page.locator(".recharts-line")).toHaveCount(0);
  await page.getByRole("button", { name: "Load more observations" }).click();
  await expect(
    page.getByRole("button", { name: "Load more observations" }),
  ).toHaveCount(0);
  await page.getByLabel("What do you want to track?").selectOption("WIN_RATE");
  await expect(
    page.getByRole("img", { name: "Win rate trends" }),
  ).toBeVisible();
  await expect(page.getByText("Feedback Data", { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("option", { name: "Individual Reviews" }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
  if ([320, 768, 1440].includes(page.viewportSize()!.width))
    await page.screenshot({
      path: `/tmp/bvbtips-analytics-${info.project.name}.png`,
      fullPage: true,
    });
});
test("direct tabs, refresh and back/forward preserve the section and existing AI Coach draft", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await fixture(page);
  await page.goto("/tests/browser-harness/index.html?preview=analytics&tab=overview",{waitUntil:"domcontentloaded"});
  await expect(
    page.getByRole("tab", { name: "Overview", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("button", { name: "View Detailed Trends" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "View Detailed Trends" }).click();
  await expect(page).toHaveURL(/tab=trends/);
  await page.getByRole("tab", { name: "AI Coach", exact: true }).click();
  await page.getByLabel("Ask your volleyball coach").fill("Keep this draft");
  await page.getByRole("tab", { name: "Trends", exact: true }).click();
  await page.goBack();
  await expect(
    page.getByRole("tab", { name: "AI Coach", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Ask your volleyball coach")).toHaveValue(
    "Keep this draft",
  );
  await page.goForward();
  await expect(
    page.getByRole("tab", { name: "Trends", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page.goto("/tests/browser-harness/index.html?preview=analytics&tab=coach",{waitUntil:"domcontentloaded"});
  await page.reload({waitUntil:"domcontentloaded"});
  await expect(
    page.getByRole("tab", { name: "AI Coach", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Ask your volleyball coach")).toBeVisible();
  expect(errors).toEqual([]);
});
