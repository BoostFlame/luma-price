import { expect, test } from "@playwright/test";

import { HELPER_STATE, openAccountMenu, visit } from "./support/accounts";

const LIGHT = "rgb(245, 246, 251)";
const DARK = "rgb(11, 15, 25)";

const bodyBg = (page: import("@playwright/test").Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

for (const path of ["/", "/en"]) {
  test(`dark device shows the dark theme at ${path}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto(path);
    expect(await bodyBg(page)).toBe(DARK);
    await page.screenshot({
      path: `test-results/home-dark${path === "/" ? "-es" : "-en"}.png`,
    });
  });

  test(`light device shows the light theme at ${path}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto(path);
    expect(await bodyBg(page)).toBe(LIGHT);
    await page.screenshot({
      path: `test-results/home-light${path === "/" ? "-es" : "-en"}.png`,
    });
  });
}

// AC-6.6: a picked theme wins over the phone's setting.
test("picking Oscuro on a light phone, or Claro on a dark phone, wins at once, after a reload, after a language change and on the sign-in page", async ({
  browser,
}) => {
  for (const { phone, pick, expected } of [
    { phone: "light", pick: "Oscuro", expected: DARK },
    { phone: "dark", pick: "Claro", expected: LIGHT },
  ] as const) {
    // A context each, so one choice doesn't carry over to the next.
    const context = await browser.newContext({
      storageState: HELPER_STATE,
      colorScheme: phone,
    });
    const page = await context.newPage();

    await visit(page, "/");
    const menu = await openAccountMenu(page);
    await menu.getByText(pick, { exact: true }).click();
    await expect.poll(() => bodyBg(page)).toBe(expected);

    await page.reload();
    await page.waitForLoadState("networkidle");
    expect(await bodyBg(page)).toBe(expected);

    const reopened = await openAccountMenu(page);
    await reopened.getByText("English", { exact: true }).click();
    await expect(page).toHaveURL(/\/en$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect.poll(() => bodyBg(page)).toBe(expected);

    // Only this browser forgets the session; the shared Helper stays signed in.
    await context.clearCookies();
    await page.goto("/en/sign-in");
    await expect(page).toHaveURL(/\/en\/sign-in$/);
    expect(await bodyBg(page)).toBe(expected);
    await context.close();
  }
});

test("picking Sistema again follows the phone", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await visit(page, "/");
  const menu = await openAccountMenu(page);
  await menu.getByText("Oscuro", { exact: true }).click();
  await expect.poll(() => bodyBg(page)).toBe(DARK);

  await menu.getByText("Sistema", { exact: true }).click();
  await expect.poll(() => bodyBg(page)).toBe(LIGHT);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => bodyBg(page)).toBe(DARK);
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => bodyBg(page)).toBe(LIGHT);

  await page.reload();
  expect(await bodyBg(page)).toBe(LIGHT);
});

test("theme follows a device change without reload", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/en");
  expect(await bodyBg(page)).toBe(LIGHT);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => bodyBg(page)).toBe(DARK);
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => bodyBg(page)).toBe(LIGHT);
});
