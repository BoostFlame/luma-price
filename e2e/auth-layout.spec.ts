import { expect, test, type Page } from "@playwright/test";

import {
  expectNoSidewaysScroll,
  expectTitle,
  HELPER_STATE,
  visit,
} from "./support/accounts";

// AC-5.8: the sign-in and reset pages at every screen size.
test.use({ storageState: { cookies: [], origins: [] } });

const SCREENS = [
  "/sign-in",
  "/reset-password",
  "/reset-password/new?token_hash=abc",
  "/reset-password/new",
];

/** Resizes the open page, for states that a reload would lose. */
async function expectGrows(page: Page) {
  const widths: number[] = [];
  for (const width of [360, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const card = page.getByTestId("auth-card");
    await expect(card).toBeVisible();
    await expectNoSidewaysScroll(page);
    widths.push((await card.boundingBox())!.width);
  }
  const [, tablet, desktop, large] = widths;
  expect(desktop).toBeGreaterThan(tablet);
  expect(large).toBeGreaterThan(desktop);
}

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

for (const { prefix, email, button, sent } of [
  {
    prefix: "",
    email: "Correo electrónico",
    button: "Enviar enlace",
    sent: "Revisa tu correo",
  },
  {
    prefix: "/en",
    email: "Email",
    button: "Send link",
    sent: "Check your email",
  },
]) {
  test(`${prefix}/reset-password sent message grows with the screen`, async ({
    page,
  }) => {
    await visit(page, `${prefix}/reset-password`);
    // No account has this long address.
    await page
      .getByLabel(email, { exact: true })
      .fill("nadie-con-una-direccion-muy-larga-1234@example.com");
    await page.getByRole("button", { name: button }).click();
    await expect(page.getByText(sent)).toBeVisible();
    await expectGrows(page);
  });
}

test.describe("signed in", () => {
  test.use({ storageState: HELPER_STATE });

  for (const { prefix, title } of [
    { prefix: "", title: "Contraseña guardada" },
    { prefix: "/en", title: "Password saved" },
  ]) {
    test(`${prefix}/reset-password/done grows with the screen`, async ({
      page,
    }) => {
      await visit(page, `${prefix}/reset-password/done`);
      await expectTitle(page, title);
      await expectGrows(page);
    });
  }
});

test("screen titles are one step smaller from 768 px up", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 900 });
  await visit(page, "/reset-password");
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveCSS("font-size", "22px");
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(title).toHaveCSS("font-size", "20px");
});
