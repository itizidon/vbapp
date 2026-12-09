import { test, expect } from "@playwright/test";

for (const session of ["guest", "authenticated"]) {
  test(`${session} feedback keeps focus on the current interaction`, async ({
    page,
  }) => {
    await page.route("**/api/graphql", (route) => {
      const { query } = route.request().postDataJSON();
      return route.fulfill({
        json: {
          data: query.includes("FeedbackReviewers")
            ? { feedbackReviewers: [] }
            : query.includes("FeedbackInvitation")
              ? {
                  feedbackInvitation: {
                    recipientId: "recipient",
                    recipientUsername: "Recipient",
                    assignedReviewer: null,
                    approvalRequired: false,
                    guestSession: false,
                    reviewMode: "INDIVIDUAL_MATCHES",
                    sport: {
                      id: "beach",
                      name: "Beach Volleyball",
                      slug: "beach-volleyball",
                      skills: [
                        "Attack",
                        "Defense",
                        "Passing",
                        "Setting",
                        "Serving",
                      ].map((name) => ({
                        id: name.toLowerCase(),
                        sportId: "beach",
                        name,
                        slug: name.toLowerCase(),
                        active: true,
                        description: `${name} description.`,
                        requiredForSelfAssessment: false,
                      })),
                    },
                    matches: [1, 2].map((n) => ({
                      id: `match-${n}`,
                      playedAt: "2026-12-01T12:00:00Z",
                      teams: [
                        { teamNumber: 1, score: 21, players: ["Recipient"] },
                        { teamNumber: 2, score: 18, players: ["Opponent"] },
                      ],
                      unassignedPlayers: [],
                    })),
                    match: null,
                  },
                }
              : {},
        },
      });
    });
    await page.goto(
      `/tests/browser-harness/feedback-focus.html?session=${session}`,
    );
    const notes = page.getByLabel("Written feedback for this match");
    await notes.fill("Good coverage");
    const rating = page.getByRole("slider", {
      name: "Attacking rating",
      exact: true,
    });
    await rating.click();
    await expect(notes).not.toBeFocused();
    await expect(rating).toBeFocused();
    await expect(notes).toHaveValue("Good coverage");
    if (session === "guest") {
      const name = page.getByLabel("Guest name (optional)", { exact: true });
      await name.fill("Jamie");
      await name.evaluate((node: HTMLInputElement) =>
        node.setSelectionRange(2, 2),
      );
      await page.keyboard.type("y");
      await expect(name).toBeFocused();
      expect(
        await name.evaluate((node: HTMLInputElement) => node.selectionStart),
      ).toBe(3);
      await rating.click();
      await expect(name).not.toBeFocused();
      await expect(rating).toBeFocused();
      await expect(name).toHaveValue("Jaymie");
    } else {
      await page.getByRole("button", { name: "Remove", exact: true }).click();
      const search = page.getByRole("combobox", { name: "Feedback giver" });
      await search.fill("Other player");
      await rating.click();
      await expect(search).not.toBeFocused();
      await expect(search).toHaveValue("Other player");
      await expect(rating).toBeFocused();
    }
    const defense = page.getByRole("button", { name: /^Defense/ });
    await notes.click();
    await defense.click();
    await expect(defense).toBeFocused();
    const comment = page.getByLabel("Defense comment");
    await comment.fill("Digging well");
    // Check that keystrokes update the same node without resetting its caret.
    await comment.evaluate((node: HTMLTextAreaElement) =>
      node.setSelectionRange(8, 8),
    );
    await page.keyboard.type("very ");
    await expect(comment).toBeFocused();
    await expect(comment).toHaveValue("Digging very well");
    expect(
      await comment.evaluate(
        (node: HTMLTextAreaElement) => node.selectionStart,
      ),
    ).toBe(13);
    await page.keyboard.press("Tab");
    await expect(comment).not.toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(comment).toBeFocused();
    const match2 = page.getByRole("button", { name: "Match 2", exact: true });
    await match2.click();
    await expect(match2).toBeFocused();
    await expect(notes).toHaveValue("");
    await notes.fill("Second match note");
    const match1 = page.getByRole("button", { name: "Match 1", exact: true });
    await match1.click();
    await expect(match1).toBeFocused();
    await expect(notes).toHaveValue("Good coverage");
    await expect(comment).toHaveValue("Digging very well");
    const cards = page.getByRole("button", {
      name: "Card Review",
      exact: true,
    });
    await cards.click();
    await expect(cards).toBeFocused();
    await page.getByLabel("Add a comment").fill("Attack note");
    const next = page.getByRole("button", { name: "Next", exact: true });
    await next.click();
    await expect(next).toBeFocused();
    await expect(page.getByLabel("Add a comment")).toHaveValue(
      "Digging very well",
    );
    const previous = page.getByRole("button", { name: "Previous category" });
    await previous.click();
    // Previous becomes disabled at the first category; native blur is allowed.
    await expect(page.getByLabel("Add a comment")).not.toBeFocused();
    await expect(page.getByLabel("Add a comment")).toHaveValue("Attack note");
    // A dirty-form exit dialog still restores focus to its navigation trigger.
    const back = page.getByRole("link", { name: "Back from feedback" });
    await back.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page
      .getByRole("button", { name: "Keep reviewing", exact: true })
      .click();
    await expect(page.getByRole("dialog")).not.toBeVisible();
    await expect(back).toBeFocused();
    await expect(page.getByLabel("Add a comment")).toHaveValue("Attack note");
  });
}
