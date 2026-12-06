import { test, expect } from "@playwright/test";
test("Received and Given stay separate, expand, paginate and fit mobile screens", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/graphql", async (route) => {
    const { variables } = route.request().postDataJSON();
    expect(variables.matchId).toBe("match-browser");
    const given = variables.direction === "GIVEN";
    await route.fulfill({
      json: {
        data: {
          myMatchFeedback: {
            totalCount: given ? 1 : 11,
            nextCursor: given || variables.cursor ? null : "cursor",
            items: [
              {
                id: given ? "given" : variables.cursor ? "older" : "received",
                recipientId: given ? "other" : "me",
                recipientUsername: "AnotherPlayer",
                reviewerId: given ? "me" : null,
                guestName: "Guest player",
                sportId: "sport",
                status: "PUBLISHED",
                createdAt: "2026-12-01T12:00:00Z",
                overallComment: given
                  ? "Useful given feedback"
                  : "Useful received feedback",
                ratings: [
                  {
                    skillId: "passing",
                    rating: 4.3,
                    comment: "Good platform and control",
                  },
                ],
              },
            ],
          },
        },
      },
    });
  });
  await page.goto("/tests/browser-harness/index.html?harness=match-feedback");
  await expect(
    page.getByRole("tab", { name: "Received (11)" }),
  ).toHaveAttribute("aria-selected", "true");
  await page.locator("summary").click();
  await expect(page.getByText("Useful received feedback")).toBeVisible();
  await expect(page.getByText("Good platform and control")).toBeVisible();
  await page
    .getByRole("button", { name: "Load older received feedback" })
    .click();
  await expect(page.locator("details")).toHaveCount(2);
  await page.getByRole("tab", { name: "Given (1)" }).click();
  await expect(page.locator("details")).toHaveCount(1);
  await page.locator("summary").click();
  await expect(page.getByText("For @AnotherPlayer")).toBeVisible();
  await expect(page.getByText("Useful given feedback")).toBeVisible();
  await expect(page.getByText("Useful received feedback")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "View review" })).toHaveAttribute(
    "href",
    "/feedback/given",
  );
  await page.getByRole("tab", { name: "Given (1)" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Received (11)" })).toBeFocused();
  await expect(page.locator("details")).toHaveCount(2);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
  await page.screenshot({
    path: `/tmp/bvbtips-match-feedback-${info.project.name}.png`,
    fullPage: true,
  });
});
