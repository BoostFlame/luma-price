import { expect, test } from "@playwright/test";

import { expectNoSidewaysScroll, visit } from "./support/accounts";

// AC-5.8: the sign-in and reset pages at every screen size.
test.use({ storageState: { cookies: [], origins: [] } });

const SCREENS = [
  "/sign-in",
  "/reset-password",
  "/reset-password/new?token_hash=abc",
  "/reset-password/new",
];

for (const prefix of ["", "/en"]) {
  for (const screen of SCREENS) {
    test(`${prefix}${screen} grows with the screen`, async ({ page }) => {
      const widths: number[] = [];
      for (const width of [360, 768, 1280, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await visit(page, `${prefix}${screen}`);
        const card = page.getByTestId("auth-card");
        await expect(card).toBeVisible();
        await expectNoSidewaysScroll(page);
        widths.push((await card.boundingBox())!.width);

        if (width === 360 || width === 768) {
          const size = await page.evaluate(
            () => getComputedStyle(document.body).fontSize,
          );
          expect(size).toBe(width === 360 ? "17px" : "16px");
        }
      }
      const [, tablet, desktop, large] = widths;
      expect(desktop).toBeGreaterThan(tablet);
      expect(large).toBeGreaterThan(desktop);
    });
  }
}
