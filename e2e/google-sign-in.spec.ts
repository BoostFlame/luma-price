import { expect, test, type Page } from "@playwright/test";

import {
  authCookies,
  createAccount,
  deleteAccount,
  openPasswordForm,
  PASSWORD,
  visit,
} from "./support/accounts";

// #114. Google is never called: the login service's address that leads there is
// answered with a small page of our own.

// Every test here starts signed out.
test.use({ storageState: { cookies: [], origins: [] } });

const created: string[] = [];

test.afterEach(async () => {
  while (created.length) await deleteAccount(created.pop()!);
});

const FAKE_GOOGLE = "Google de prueba";

test.beforeEach(async ({ page }) => {
  await page.route("**/auth/v1/authorize**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<title>Google</title><p>${FAKE_GOOGLE}</p>`,
    }),
  );
});

const languages = [
  {
    prefix: "",
    google: "Continuar con Google",
    noAccessTitle: "Esta cuenta no tiene acceso",
    noAccess:
      "Pide al administrador de la tienda que agregue tu correo de Google, o elige otra cuenta.",
    deactivatedTitle: "Tu cuenta está desactivada",
    deactivated:
      "Habla con el administrador de la tienda para volver a entrar.",
    withPassword: "Entrar con correo y contraseña",
    orPassword: "o con tu contraseña",
    backToGoogle: "Volver a solo Google",
    email: "Correo electrónico",
    password: "Contraseña",
    submit: "Entrar",
    home: "El catálogo de precios llega pronto.",
  },
  {
    prefix: "/en",
    google: "Continue with Google",
    noAccessTitle: "This account doesn't have access",
    noAccess:
      "Ask the store's admin to add your Google email, or choose another account.",
    deactivatedTitle: "Your account is deactivated",
    deactivated: "Talk to the store's admin to get access again.",
    withPassword: "Sign in with email and password",
    orPassword: "or with your password",
    backToGoogle: "Back to Google only",
    email: "Email",
    password: "Password",
    submit: "Sign in",
    home: "The price catalog is coming soon.",
  },
];

const googleButton = (page: Page, name = "Continuar con Google") =>
  page.getByRole("button", { name, exact: true });

/** Taps the Google button and waits until the page has left for Google. */
async function leaveForGoogle(page: Page, name?: string) {
  const button = googleButton(page, name);
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.getByText(FAKE_GOOGLE)).toBeVisible();
}

const unfinished = (page: Page) =>
  page.getByText("No terminaste de entrar", { exact: true });

// AC-1
test("the button opens Google with the account chooser and the app's return address", async ({
  page,
}) => {
  await visit(page, "/sign-in");
  const app = new URL(page.url()).origin;

  await leaveForGoogle(page);

  const google = new URL(page.url());
  expect(google.searchParams.get("provider")).toBe("google");
  expect(google.searchParams.get("prompt")).toBe("select_account");
  expect(google.searchParams.get("redirect_to")).toBe(
    `${app}/api/auth/callback`,
  );
});

// Design: the shared Button shrinks an icon that has no size of its own.
test("Google's logo shows at 20 px", async ({ page }) => {
  await visit(page, "/sign-in");

  const logo = googleButton(page).locator("svg");
  await expect(logo).toHaveCSS("width", "20px");
  await expect(logo).toHaveCSS("height", "20px");
});

// AC-2
test("an account that was not added sees the no-access message, in Spanish and English", async ({
  page,
}) => {
  for (const language of languages) {
    await visit(page, `${language.prefix}/sign-in`);
    await leaveForGoogle(page, language.google);

    await page.goto(
      "/api/auth/callback?error=access_denied&error_code=signup_disabled",
    );

    await expect(
      page.getByText(language.noAccessTitle, { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(language.noAccess)).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`${language.prefix}/sign-in`);
    expect(await authCookies(page)).toEqual([]);
  }
});

// AC-3
test("reason=refused shows the deactivated message, in Spanish and English", async ({
  page,
}) => {
  for (const language of languages) {
    await visit(page, `${language.prefix}/sign-in?reason=refused`);
    await expect(
      page.getByText(language.deactivatedTitle, { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(language.deactivated)).toBeVisible();
  }
});

// AC-4
test("a return with access_denied shows the unfinished message and the button works again", async ({
  page,
}) => {
  await visit(page, "/sign-in?next=%2Falgo.txt");
  await leaveForGoogle(page);

  await page.goto("/api/auth/callback?error=access_denied");
  await page.waitForLoadState("networkidle");

  await expect(unfinished(page)).toBeVisible();
  const address = new URL(page.url());
  expect(address.pathname).toBe("/sign-in");
  expect(address.searchParams.get("next")).toBe("/algo.txt");

  await expect(googleButton(page)).toBeEnabled();
  await leaveForGoogle(page);
});

// AC-4
test("going back from Google shows the unfinished message and keeps the wanted page", async ({
  page,
}) => {
  await visit(page, "/sign-in?next=%2Falgo.txt");
  await leaveForGoogle(page);

  await page.goBack();

  await expect(unfinished(page)).toBeVisible();
  expect(new URL(page.url()).searchParams.get("next")).toBe("/algo.txt");
  await expect(googleButton(page)).toBeEnabled();
});

// AC-8
test("with password sign-in on, the option opens the form, an active account signs in, and Back to Google only closes it, in Spanish and English", async ({
  page,
  context,
}) => {
  const account = await createAccount();
  created.push(account.id);

  for (const language of languages) {
    await context.clearCookies();
    await visit(page, `${language.prefix}/sign-in`);
    const email = page.getByLabel(language.email, { exact: true });
    const option = page.getByRole("button", {
      name: language.withPassword,
      exact: true,
    });

    await expect(option).toBeVisible();
    await expect(email).toHaveCount(0);

    await option.click();
    await expect(email).toBeVisible();
    await expect(page.getByText(language.orPassword)).toBeVisible();
    await expect(googleButton(page, language.google)).toBeVisible();

    await page
      .getByRole("button", { name: language.backToGoogle, exact: true })
      .click();
    await expect(email).toHaveCount(0);

    await option.click();
    await email.fill(account.email);
    await page.getByLabel(language.password, { exact: true }).fill(PASSWORD);
    await page
      .getByRole("button", { name: language.submit, exact: true })
      .click();
    await expect(page.getByText(language.home)).toBeVisible();
  }
});

// AC-8
test("the forgot password link is not shown with the password form closed or open", async ({
  page,
}) => {
  const forgot = page.getByRole("link", { name: "¿Olvidaste tu contraseña?" });
  await visit(page, "/sign-in");
  await expect(
    page.getByRole("heading", { level: 1, name: "LumaPrice" }),
  ).toBeVisible();
  await expect(forgot).toHaveCount(0);

  await openPasswordForm(page);
  await expect(page.getByLabel("Correo electrónico")).toBeVisible();
  await expect(forgot).toHaveCount(0);
});
