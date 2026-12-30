import { expect, test, type Browser } from "@playwright/test";

import { ADMIN_STATE, expectTitle, HELPER_STATE } from "./support/accounts";

// Admin pages are refused on the server (AC-6.3). Tests use the shared Helper
// unless they say so.

const MARKER = "admin-page";

/** The server's answer as text, before any script runs. */
async function rawAnswer(browser: Browser, storageState: string) {
  const context = await browser.newContext({ storageState });
  const response = await context.request.get("/users");
  const body = await response.text();
  await context.close();
  return body;
}

test("a Helper opening /users, /settings, /en/users or /en/settings lands on the admins-only page, and its button goes home", async ({
  page,
}) => {
  for (const { prefix, title, goHome } of [
    {
      prefix: "",
      title: "Esta página es solo para administradores",
      goHome: "Ir al inicio",
    },
    {
      prefix: "/en",
      title: "This page is for admins only",
      goHome: "Go to home",
    },
  ]) {
    for (const path of ["/users", "/settings"]) {
      await page.goto(`${prefix}${path}`);
      await expect(page).toHaveURL(new RegExp(`${prefix}/admins-only$`));
      await expectTitle(page, title);
      await expect(page.getByTestId(MARKER)).toHaveCount(0);

      await page.getByRole("link", { name: goHome }).click();
      await expect(page).toHaveURL((url) => url.pathname === (prefix || "/"));
    }
  }
});

test("the server's raw answer for /users holds the admin-page marker for an Admin and never for a Helper", async ({
  browser,
}) => {
  expect(await rawAnswer(browser, ADMIN_STATE)).toContain(
    `data-testid="${MARKER}"`,
  );
  expect(await rawAnswer(browser, HELPER_STATE)).not.toContain(MARKER);
});

test.describe("as an Admin", () => {
  test.use({ storageState: ADMIN_STATE });

  test("an Admin opening /admins-only is sent home", async ({ page }) => {
    for (const prefix of ["", "/en"]) {
      await page.goto(`${prefix}/admins-only`);
      await expect(page).toHaveURL((url) => url.pathname === (prefix || "/"));
    }
  });
});

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("a signed-out person opening /users is sent to sign in and the wanted page is kept", async ({
    page,
  }) => {
    await page.goto("/users");
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fusers$/);
  });
});
