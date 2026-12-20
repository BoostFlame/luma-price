import { expect, test } from "@playwright/test";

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

test("theme follows a device change without reload", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/en");
  expect(await bodyBg(page)).toBe(LIGHT);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => bodyBg(page)).toBe(DARK);
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => bodyBg(page)).toBe(LIGHT);
});
