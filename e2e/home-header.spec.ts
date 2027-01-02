import { expect, test, type Locator } from "@playwright/test";

import { ADMIN_STATE, expectNoSidewaysScroll } from "./support/accounts";

// The header and navigation of the signed-in shell (#18). An Admin has the
// most to fit: the app name, three page links and the account button.
test.use({ storageState: ADMIN_STATE });

const LANGUAGES = [
  {
    path: "/",
    nav: "Navegación",
    account: /^Abrir mi cuenta: /,
    links: ["Inicio", "Usuarios", "Ajustes"],
  },
  {
    path: "/en",
    nav: "Navigation",
    account: /^Open my account: /,
    links: ["Home", "Users", "Settings"],
  },
];

const HEIGHT = 900;

async function box(locator: Locator) {
  await expect(locator).toBeVisible();
  return (await locator.boundingBox())!;
}

test("the shell fits at 360, 768, 1280 and 1920 px in both languages, with tabs at the bottom under 768 px and links in the header from 768 px", async ({
  page,
}) => {
  for (const { path, nav, account, links } of LANGUAGES) {
    for (const width of [360, 768, 1280, 1920]) {
      const at = `${path} at ${width} px`;
      await page.setViewportSize({ width, height: HEIGHT });
      await page.goto(path);

      const header = page.getByRole("banner");
      const navigation = page.getByRole("navigation", { name: nav });
      const button = header.getByRole("button", { name: account });

      // The account button first: a placeholder header shows until it loads,
      // and measuring while React swaps the two finds nothing.
      const avatar = await box(button);
      const bar = await box(header);
      const brand = await box(
        header.getByRole("link", { name: "LumaPrice", exact: true }),
      );
      await expect(navigation, at).toHaveCount(1);
      await expect(navigation.getByRole("link"), at).toHaveCount(links.length);
      await expectNoSidewaysScroll(page);

      for (const item of [brand, avatar]) {
        expect(item.x, at).toBeGreaterThanOrEqual(0);
        expect(item.x + item.width, at).toBeLessThanOrEqual(width);
      }
      expect(avatar.width, at).toBeGreaterThanOrEqual(44);
      expect(avatar.height, at).toBeGreaterThanOrEqual(44);

      for (const name of links) {
        const link = await box(
          navigation.getByRole("link", { name, exact: true }),
        );
        expect(link.width, `${name}, ${at}`).toBeGreaterThanOrEqual(44);
        expect(link.height, `${name}, ${at}`).toBeGreaterThanOrEqual(44);
        expect(link.x, `${name}, ${at}`).toBeGreaterThanOrEqual(0);
        expect(link.x + link.width, `${name}, ${at}`).toBeLessThanOrEqual(
          width,
        );
      }

      const tabs = await box(navigation);
      if (width < 768) {
        await expect(header.getByRole("navigation"), at).toHaveCount(0);
        expect(tabs.y, at).toBeGreaterThan(HEIGHT / 2);
        expect(tabs.y + tabs.height, at).toBeLessThanOrEqual(HEIGHT);
        expect(tabs.y + tabs.height, at).toBeGreaterThanOrEqual(HEIGHT - 40);
      } else {
        await expect(header.getByRole("navigation"), at).toHaveCount(1);
        expect(tabs.y, at).toBeGreaterThanOrEqual(bar.y);
        expect(tabs.y + tabs.height, at).toBeLessThanOrEqual(
          bar.y + bar.height,
        );
      }
    }
  }
});
