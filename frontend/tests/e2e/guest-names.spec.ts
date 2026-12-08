import { test, expect } from "@playwright/test";
for (const theme of ["light", "dark"]) {
  test(`autocomplete supports touch, keyboard and no overflow in ${theme} mode`, async ({
    page,
  }, testInfo) => {
    await page.goto("/tests/browser-harness/guest-names.html");
    await page.evaluate(
      (theme) => (document.documentElement.className = theme),
      theme,
    );
    const input = page.getByRole("combobox", { name: "Guest name" });
    await input.fill("Michael Chen");
    await page
      .getByRole("button", { name: "Simulate successful action" })
      .click();
    await input.fill("Sarah");
    await input.press("Escape");
    await page
      .getByRole("button", { name: "Simulate successful action" })
      .click();
    await page.reload();
    await page.evaluate(
      (theme) => (document.documentElement.className = theme),
      theme,
    );
    await expect(input).toHaveValue("");
    await input.click();
    await expect(page.getByRole("option")).toHaveCount(2);
    await input.fill("CHEN");
    const option = page.getByRole("option", {
      name: "Michael Chen",
      exact: true,
    });
    await expect(option).toBeVisible();
    const box = await option.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.screenshot({
      path: testInfo.outputPath("guest-suggestions.png"),
    });
    await option.tap();
    await expect(input).toHaveValue("Michael Chen");
    await expect(page.getByRole("listbox")).not.toBeVisible();
    await page.getByRole("button", { name: "Clear name" }).click();
    await input.click();
    await input.press("ArrowDown");
    await input.press("Enter");
    await expect(input).toHaveValue("Sarah");
    await input.click();
    await input.press("Escape");
    await expect(input).toHaveAttribute("aria-expanded", "false");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}
test("account switches isolate names and removal clears only local suggestions", async ({
  page,
}) => {
  await page.goto("/tests/browser-harness/guest-names.html");
  await page.getByRole("button", { name: "Account one", exact: true }).click();
  const input = page.getByRole("combobox", { name: "Guest name" });
  await input.fill("Private name");
  await page
    .getByRole("button", { name: "Simulate successful action" })
    .click();
  await page.getByRole("button", { name: "Account two", exact: true }).click();
  await input.click();
  await expect(page.getByRole("option")).toHaveCount(0);
  await page.getByRole("button", { name: "Account one", exact: true }).click();
  await input.click();
  await expect(
    page.getByRole("option", { name: /Private name/ }),
  ).toBeVisible();
  await page.getByText("Manage local suggestions").click();
  await page
    .getByRole("button", { name: "Remove saved name: Private name" })
    .click();
  await expect(page.getByRole("listbox")).not.toBeVisible();
  await expect(input).toHaveValue("");
});
