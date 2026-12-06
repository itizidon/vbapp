import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MatchFeedbackTabs } from "../src/components/match-feedback-tabs";
const skill = {
  id: "passing",
  sportId: "sport",
  name: "Passing",
  slug: "passing",
  active: true,
  requiredForSelfAssessment: false,
};
afterEach(() => vi.unstubAllGlobals());
it("separates server-scoped Received/Given with real totals, expandable details and independent pagination", async () => {
  const fetcher = vi.fn(async (_url, options) => {
    const { query, variables } = JSON.parse(options.body);
    expect(query).toContain("myMatchFeedback");
    expect(variables.matchId).toBe("match-1");
    expect(variables).not.toHaveProperty("reviewerId");
    const given = variables.direction === "GIVEN";
    const id = given ? "given" : variables.cursor ? "older" : "received";
    return {
      ok: true,
      json: async () => ({
        data: {
          myMatchFeedback: {
            totalCount: given ? 1 : 12,
            nextCursor: given || variables.cursor ? null : "older-cursor",
            items: [
              {
                id,
                recipientId: given ? "other" : "me",
                reviewerId: given ? "me" : null,
                recipientUsername: "RecipientName",
                guestName: "Me (unverified nickname)",
                sportId: "sport",
                matchId: "match-1",
                createdAt: "2026-11-10T10:00:00Z",
                status: "PUBLISHED",
                overallComment: given ? "Given comment" : "Received comment",
                ratings: [
                  { skillId: "passing", rating: 4.3, comment: "Good platform" },
                ],
              },
            ],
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
      <MatchFeedbackTabs matchId="match-1" skills={[skill]} />
    </QueryClientProvider>,
  );
  await screen.findByRole("tab", { name: "Received (12)" });
  expect(screen.getByRole("tab", { name: "Received (12)" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await screen.findByRole("tab", { name: "Given (1)" });
  expect(screen.getByText(/From Me \(unverified nickname\)/)).toBeVisible();
  expect(screen.queryByText("For @RecipientName")).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: "Load older received feedback" }),
  );
  await screen.findAllByText(/From Me \(unverified nickname\)/);
  fireEvent.click(screen.getByRole("tab", { name: "Given (1)" }));
  await screen.findByText("For @RecipientName");
  expect(
    screen.queryByText(/From Me \(unverified nickname\)/),
  ).not.toBeInTheDocument();
  const summary = screen.getByText("For @RecipientName").closest("summary")!;
  fireEvent.click(summary);
  expect(screen.getByText("Given comment")).toBeVisible();
  expect(screen.getByText("Good platform")).toBeVisible();
  expect(screen.getByRole("link", { name: "View review" })).toHaveAttribute(
    "href",
    "/feedback/given",
  );
  expect(
    screen.queryByRole("button", { name: "Load older received feedback" }),
  ).not.toBeInTheDocument();
});
