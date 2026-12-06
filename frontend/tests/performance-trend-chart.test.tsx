import { it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { AnalyticsChart } from "../src/components/analytics-chart";
vi.mock("recharts", () => {
  const wrap = ({ children }: any) => <div>{children}</div>;
  return {
    ResponsiveContainer: wrap,
    LineChart: wrap,
    ScatterChart: wrap,
    CartesianGrid: () => null,
    XAxis: () => null,
    YAxis: () => null,
    Tooltip: () => null,
    Legend: () => null,
    Line: ({ name, connectNulls }: any) => (
      <span data-testid="line" data-connect={String(connectNulls)}>
        {name}
      </span>
    ),
    Scatter: ({ name, line }: any) => (
      <span data-testid="scatter" data-connect={String(line)}>
        {name}
      </span>
    ),
  };
});
const categories = [{ id: "passing", name: "Passing", slug: "passing" }];
const data: any = {
  categories,
  points: [
    {
      date: "2026-11-01",
      skillId: "passing",
      dataset: "SELECTED",
      average: 4,
      count: 1,
    },
  ],
  reviews: [],
  wins: [],
  summaries: [],
  from: null,
  before: "2026-12-06T00:00:00Z",
  timeZone: "UTC",
};
it("draws individual feedback as points with no lines between reviews", () => {
  render(
    <AnalyticsChart
      data={data}
      categories={categories}
      individual
      reviews={[
        {
          feedbackId: "r",
          skillId: "passing",
          rating: 4,
          submittedAt: "2026-11-01T12:00:00Z",
          status: "PENDING",
          matchIds: [],
        },
      ]}
    />,
  );
  expect(screen.getByTestId("scatter")).toHaveAttribute(
    "data-connect",
    "false",
  );
  expect(screen.queryByTestId("line")).not.toBeInTheDocument();
});
it("names both comparison series and never connects missing days", () => {
  render(<AnalyticsChart data={data} categories={categories} compare />);
  expect(screen.getByText("Passing · All Received")).toBeInTheDocument();
  expect(screen.getByText("Passing · Approved Only")).toBeInTheDocument();
  expect(
    screen
      .getAllByTestId("line")
      .every((n) => n.getAttribute("data-connect") === "false"),
  ).toBe(true);
});
