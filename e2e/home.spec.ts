import { expect, test } from "@playwright/test";

import {
  expectNoSidewaysScroll,
  openAccountMenu,
  visit,
} from "./support/accounts";

// These run signed in, with the session made by auth.setup.ts.

for (const width of [360, 1280]) {
  test(`home doesn't scroll sideways at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await expect(page.locator("main")).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
}

// Playwright devices send Accept-Language: en-US, so this also proves the
// browser language does not override the Spanish default.
test("home page is in Spanish by default", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(
    page.getByText("Encuentra el precio de cualquier producto en segundos."),
  ).toBeVisible();
});

// AC-2.1/2.5: CI runs these with Supabase env variables set (local Supabase).
// The pages must still load cleanly in both languages.
for (const url of ["/", "/en"]) {
  test(`${url} loads without errors`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });

    const response = await page.goto(url);
    expect(response?.ok()).toBe(true);
    await expect(page.locator("main")).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("user can switch to English and back", async ({ page }) => {
  await visit(page, "/");
  const menu = await openAccountMenu(page);
  await menu.getByText("English", { exact: true }).click();
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  // Only inside <main>: Next.js can repeat the page's heading in its hidden
  // announcer. Not by role: the open menu hides the page from role queries.
  await expect(
    page.locator("main").getByText("Find any product's price in seconds."),
  ).toBeVisible();

  // The menu stays open after the language changes.
  await page.getByRole("dialog").getByText("Español", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
});
