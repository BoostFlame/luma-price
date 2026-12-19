import { expect, test } from "@playwright/test";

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

test("user can switch to English and back", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(
    page.getByText("Find any product's price in seconds."),
  ).toBeVisible();

  await page.getByRole("link", { name: "Español" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
});
