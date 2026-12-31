import { expect, test } from "@playwright/test";

import {
  accountEmail,
  ADMIN_ID,
  ADMIN_STATE,
  expectNoSidewaysScroll,
  expectTitle,
  HELPER_ID,
  openAccountMenu,
  visit,
} from "./support/accounts";

// The signed-in shell (#18). Tests use the shared Helper unless they say so.

const LANGUAGES = [
  {
    path: "/",
    open: "Abrir mi cuenta",
    title: "Mi cuenta",
    role: "Ayudante",
    language: "Idioma",
    current: "Español",
    theme: "Tema",
    themes: ["Claro", "Oscuro", "Sistema"],
    signOut: "Cerrar sesión",
  },
  {
    path: "/en",
    open: "Open my account",
    title: "My account",
    role: "Helper",
    language: "Language",
    current: "English",
    theme: "Theme",
    themes: ["Light", "Dark", "System"],
    signOut: "Sign out",
  },
];

// AC-6.1
test("a Helper sees the app name and account button in the header of / and /en, and no language switch there", async ({
  page,
}) => {
  const email = await accountEmail(HELPER_ID);

  for (const { path, open } of LANGUAGES) {
    await page.goto(path);
    const header = page.getByRole("banner");
    await expect(
      header.getByRole("link", { name: "LumaPrice", exact: true }),
    ).toBeVisible();
    await expect(
      header.getByRole("button", { name: `${open}: ${email}` }),
    ).toBeVisible();
    for (const name of ["Español", "English"]) {
      await expect(page.getByRole("link", { name })).toHaveCount(0);
      await expect(page.getByRole("radio", { name })).toHaveCount(0);
    }
  }
});

test("the account menu shows the person's email, role, language, theme and Sign out, in Spanish and English", async ({
  page,
}) => {
  const email = await accountEmail(HELPER_ID);

  for (const text of LANGUAGES) {
    await page.goto(text.path);
    await page.getByRole("button", { name: `${text.open}: ${email}` }).click();
    const menu = page.getByRole("dialog", { name: text.title });

    await expect(menu.getByText(email, { exact: true })).toBeVisible();
    await expect(menu.getByText(text.role, { exact: true })).toBeVisible();
    const language = menu.getByRole("group", { name: text.language });
    await expect(language.getByRole("radio")).toHaveCount(2);
    await expect(
      language.getByRole("radio", { name: text.current }),
    ).toBeChecked();
    const theme = menu.getByRole("group", { name: text.theme });
    await expect(theme.getByRole("radio")).toHaveCount(3);
    for (const name of text.themes) {
      await expect(theme.getByRole("radio", { name })).toBeVisible();
    }
    await expect(
      theme.getByRole("radio", { name: text.themes[2] }),
    ).toBeChecked();
    await expect(
      menu.getByRole("button", { name: text.signOut }),
    ).toBeVisible();
  }
});

test.describe("as an Admin", () => {
  test.use({ storageState: ADMIN_STATE });

  test("picking English on /users opens /en/users with the menu still open and English focused, and a reload doesn't reopen it", async ({
    page,
  }) => {
    await visit(page, "/users");
    const menu = await openAccountMenu(page);
    await menu.getByText("English", { exact: true }).click();

    await expect(page).toHaveURL(/\/en\/users$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    const english = page
      .getByRole("dialog", { name: "My account" })
      .getByRole("radio", { name: "English" });
    await expect(english).toBeChecked();
    await expect(english).toBeFocused();

    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(
      page.getByRole("button", { name: /^Open my account: / }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  // AC-6.2
  test("an Admin sees Inicio, Usuarios and Ajustes, opens each one, and the open one is marked as current", async ({
    page,
  }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Navegación" });
    const link = (name: string) => nav.getByRole("link", { name, exact: true });
    const names = ["Inicio", "Usuarios", "Ajustes"];

    async function expectCurrent(current: string) {
      for (const name of names) {
        if (name === current) {
          await expect(link(name)).toHaveAttribute("aria-current", "page");
        } else {
          await expect(link(name)).not.toHaveAttribute("aria-current");
        }
      }
    }

    await expectCurrent("Inicio");

    await link("Usuarios").click();
    await expect(page).toHaveURL(/\/users$/);
    await expectTitle(page, "Usuarios");
    await expectCurrent("Usuarios");

    await link("Ajustes").click();
    await expect(page).toHaveURL(/\/settings$/);
    await expectTitle(page, "Ajustes");
    await expectCurrent("Ajustes");

    await link("Inicio").click();
    await expect(page).toHaveURL(/\/$/);
    await expectCurrent("Inicio");
  });

  // AC-6.5
  test("with a long email at 360 by 640 px, the menu doesn't scroll sideways, Sign out can be reached, and every control is at least 44 px high", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    const email = await accountEmail(ADMIN_ID);
    expect(email.length).toBeGreaterThan(40);

    await page.goto("/");
    const trigger = page.getByRole("button", {
      name: `Abrir mi cuenta: ${email}`,
    });
    expect((await trigger.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const menu = await openAccountMenu(page);
    await expect(menu.getByText(email, { exact: true })).toBeVisible();

    await expectNoSidewaysScroll(page);
    expect(
      await menu.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);

    const buttons = menu.getByRole("button");
    await expect(buttons).toHaveCount(2);
    for (const button of await buttons.all()) {
      expect(
        await button.evaluate((el) => (el as HTMLElement).offsetHeight),
      ).toBeGreaterThanOrEqual(44);
    }
    const radios = menu.getByRole("radio");
    await expect(radios).toHaveCount(5);
    for (const radio of await radios.all()) {
      // The segment a finger taps is the input or its label.
      const height = await radio.evaluate((el) => {
        const input = el as HTMLInputElement;
        return Math.max(
          input.offsetHeight,
          input.labels?.[0]?.offsetHeight ?? 0,
        );
      });
      expect(height).toBeGreaterThanOrEqual(44);
    }

    const signOut = menu.getByRole("button", { name: "Cerrar sesión" });
    await signOut.scrollIntoViewIfNeeded();
    await expect(signOut).toBeInViewport({ ratio: 1 });
  });
});

// AC-6.2 role test
test("a Helper sees the header but no navigation and no Usuarios or Ajustes link", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: /^Abrir mi cuenta: / }),
  ).toBeVisible();
  await page.waitForLoadState("networkidle");

  await expect(
    page.getByRole("navigation", { includeHidden: true }),
  ).toHaveCount(0);
  await expect(
    page.locator('a[href="/users"], a[href="/settings"]'),
  ).toHaveCount(0);
});

// AC-6.5
test("going offline shows the Sin conexión banner, and it leaves when the connection returns", async ({
  page,
  context,
}) => {
  await visit(page, "/");
  const banner = page.getByText("Sin conexión", { exact: true });
  await expect(banner).toHaveCount(0);

  await context.setOffline(true);
  await expect(banner).toBeVisible();
  await context.setOffline(false);
  await expect(banner).toHaveCount(0);
});
