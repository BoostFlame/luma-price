import { expect, test } from "@playwright/test";

import { fillTo500, LAST_FILL_NAME } from "./support/catalog";

// AC-3.4 (#135): 500 products on a mid-range phone. auth.teardown.ts removes
// the 475 that are added here.

// A phone's screen in both projects.
test.use({ viewport: { width: 412, height: 839 } });

test("with 500 products and a processor slowed 4 times, the list is ready under 1 second after the page loads and scrolls to the last product", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await fillTo500();

  // Counts from the load event until the last product is drawn and the page can
  // scroll.
  await page.addInitScript((name) => {
    window.addEventListener("load", () => {
      const start = performance.now();
      const check = () => {
        const drawn = Array.from(
          document.querySelectorAll('[data-testid="product-name"]'),
        ).some((el) => el.textContent === name && el.getClientRects().length);
        if (drawn && document.documentElement.scrollHeight > innerHeight) {
          document.documentElement.dataset.readyAfter = String(
            performance.now() - start,
          );
        } else requestAnimationFrame(check);
      };
      check();
    });
  }, LAST_FILL_NAME);

  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });

  const last = page
    .getByTestId("product-name")
    .filter({ hasText: LAST_FILL_NAME, visible: true });
  const times: number[] = [];
  for (let load = 0; load < 3; load += 1) {
    await page.goto("/");
    await expect(last, "the list never became ready").toBeAttached({
      timeout: 15_000,
    });
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-ready-after", /./, {
      timeout: 15_000,
    });
    times.push(Number(await html.getAttribute("data-ready-after")));
  }

  // The best of three, so another test running beside it doesn't decide.
  expect(Math.min(...times)).toBeLessThan(1000);

  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});
