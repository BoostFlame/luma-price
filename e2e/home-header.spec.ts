import { expect, test, type Page, type TestInfo } from "@playwright/test";

const PATHS = ["/", "/en"];
const SCHEMES = ["light", "dark"] as const;
type Scheme = (typeof SCHEMES)[number];

const PHONE_HEIGHT = 844;
const WIDE_HEIGHT = 900;

const title = (page: Page) => page.getByRole("heading", { level: 1 });
const header = (page: Page) => page.locator("main > header");
/** The rounded frame around both language buttons (#17). It lines up with the page. */
const frame = (page: Page) => header(page).getByRole("navigation");
const spanish = (page: Page) => page.getByRole("link", { name: "Español" });
const english = (page: Page) => page.getByRole("link", { name: "English" });

async function open(page: Page, path: string, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto(path);
}

async function box(locator: ReturnType<Page["locator"]>) {
  const rect = await locator.boundingBox();
  expect(rect).not.toBeNull();
  return rect!;
}

async function screenshot(
  page: Page,
  testInfo: TestInfo,
  width: number,
  path: string,
  scheme: Scheme,
) {
  const language = path === "/" ? "es" : "en";
  await page.screenshot({
    path: `test-results/home-header-${testInfo.project.name}-${width}-${language}-${scheme}.png`,
  });
}

for (const width of [360, 390, 767]) {
  test(`language buttons sit under the title on the left at ${width} px`, async ({
    page,
  }) => {
    for (const path of PATHS) {
      await open(page, path, width, PHONE_HEIGHT);
      const heading = await box(title(page));
      const first = await box(spanish(page));
      const buttons = await box(frame(page));

      expect
        .soft(first.y, `${path}: buttons start below the title`)
        .toBeGreaterThanOrEqual(heading.y + heading.height);
      expect
        .soft(
          Math.abs(buttons.x - heading.x),
          `${path}: buttons share the title's left edge`,
        )
        .toBeLessThanOrEqual(1);
    }
  });
}

// The result depends on the device's font, so these 390 px and 360 px tests are
// guards. The under-the-title tests prove the fix for #38.
for (const path of PATHS) {
  for (const scheme of SCHEMES) {
    test(`language buttons stay inside a 390 px screen at ${path} in ${scheme}`, async ({
      page,
    }, testInfo) => {
      await page.emulateMedia({ colorScheme: scheme });
      await open(page, path, 390, PHONE_HEIGHT);
      await screenshot(page, testInfo, 390, path, scheme);

      for (const link of [spanish(page), english(page)]) {
        await expect(link).toBeVisible();
        const rect = await box(link);
        expect(rect.x).toBeGreaterThanOrEqual(16);
        expect(rect.x + rect.width).toBeLessThanOrEqual(390 - 16);
      }
    });

    test(`header fits a 360 px screen at ${path} in ${scheme}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await open(page, path, 360, PHONE_HEIGHT);

      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(360);
      expect(
        await title(page).evaluate((h1) => h1.scrollWidth - h1.clientWidth),
      ).toBeLessThanOrEqual(0);
      const heading = await box(title(page));
      expect(heading.x).toBeGreaterThanOrEqual(0);
      expect(heading.x + heading.width).toBeLessThanOrEqual(360);
    });
  }
}

for (const width of [768, 1280]) {
  for (const scheme of SCHEMES) {
    test(`header keeps title left and buttons right at ${width} px in ${scheme}`, async ({
      page,
    }, testInfo) => {
      await page.emulateMedia({ colorScheme: scheme });

      for (const path of PATHS) {
        await open(page, path, width, WIDE_HEIGHT);
        if (width === 1280) {
          await screenshot(page, testInfo, width, path, scheme);
        }

        const bar = await box(header(page));
        const heading = await box(title(page));
        const first = await box(spanish(page));
        const buttons = await box(frame(page));

        expect(Math.abs(heading.x - bar.x)).toBeLessThanOrEqual(1);
        expect(
          Math.abs(buttons.x + buttons.width - (bar.x + bar.width)),
        ).toBeLessThanOrEqual(1);
        expect(first.x).toBeGreaterThanOrEqual(heading.x + heading.width);
        expect(
          Math.abs(
            heading.y + heading.height / 2 - (first.y + first.height / 2),
          ),
        ).toBeLessThanOrEqual(1);
      }
    });
  }
}

for (const path of PATHS) {
  test(`language buttons keep their size and mark the current language at ${path}`, async ({
    page,
  }) => {
    await open(page, path, 390, PHONE_HEIGHT);

    for (const link of [spanish(page), english(page)]) {
      const rect = await box(link);
      expect(rect.width).toBeGreaterThanOrEqual(44);
      expect(rect.height).toBeGreaterThanOrEqual(44);
    }

    const current = path === "/" ? spanish(page) : english(page);
    const other = path === "/" ? english(page) : spanish(page);
    await expect(current).toHaveAttribute("aria-current", "true");
    await expect(other).not.toHaveAttribute("aria-current");
  });
}
