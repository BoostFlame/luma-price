import { expect, test, type Page } from "@playwright/test";
import {
  combineChunks,
  createChunks,
  stringFromBase64URL,
  stringToBase64URL,
} from "@supabase/ssr";

import {
  authCookies,
  createAccount,
  deleteAccount,
  expectHome,
  expectTitle,
  openPasswordForm,
  PASSWORD,
  setActive,
  signInThroughPage,
  visit,
  type Account,
} from "./support/accounts";

// Every test here starts signed out, with accounts of its own.
test.use({ storageState: { cookies: [], origins: [] } });

const created: string[] = [];

async function account(options?: Parameters<typeof createAccount>[0]) {
  const made: Account = await createAccount(options);
  created.push(made.id);
  return made;
}

test.afterEach(async () => {
  while (created.length) await deleteAccount(created.pop()!);
});

const wrongText = (page: Page) =>
  page.getByText("El correo o la contraseña no son correctos.");

async function signInInEnglish(page: Page, email: string) {
  await openPasswordForm(page);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

for (const role of ["helper", "admin"] as const) {
  // AC-5.1
  test(`an active ${role} signs in and reaches home`, async ({ page }) => {
    const { email } = await account({ role });
    await visit(page, "/sign-in");
    await signInThroughPage(page, email);
    await expect(page).toHaveURL(/\/$/);
    await expectHome(page);

    // Sign in is skipped from now on.
    await page.goto("/sign-in");
    await expect(page).toHaveURL(/\/$/);
  });
}

// AC-5.2
test("a wrong password and an unknown email get the same answer", async ({
  page,
}) => {
  const { email } = await account();
  await visit(page, "/sign-in");

  for (const [who, password] of [
    [email, "no-es-esta"],
    ["nadie@example.com", "no-es-esta"],
  ]) {
    await signInThroughPage(page, who, password);
    await expect(wrongText(page)).toBeVisible();
    await expect(page.getByLabel("Correo electrónico")).toHaveValue(who);
    await expect(page.getByLabel("Contraseña", { exact: true })).toHaveValue(
      "",
    );
  }
  expect(await authCookies(page)).toEqual([]);
});

test("the wrong-login message follows the language", async ({ page }) => {
  await visit(page, "/en/sign-in");
  await openPasswordForm(page);
  await page.getByLabel("Email", { exact: true }).fill("nadie@example.com");
  await page.getByLabel("Password", { exact: true }).fill("not-this");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByText("The email or password isn't right."),
  ).toBeVisible();
});

test("fields to fix are marked before anything is sent", async ({ page }) => {
  await visit(page, "/sign-in");
  await signInThroughPage(page, "ayudante@", "");
  await expect(page.getByText("Escribe un correo válido")).toBeVisible();
  await expect(page.getByText("Escribe tu contraseña.")).toBeVisible();
  await expect(page.getByLabel("Correo electrónico")).toBeFocused();
});

// AC-5.3
test("signed-out people are sent to sign in, in their language", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/en");
  await expect(page).toHaveURL(/\/en\/sign-in$/);
  await page.goto("/algo.txt");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Falgo\.txt$/);
});

test("signing in returns to the page that was wanted", async ({ page }) => {
  const { email } = await account();
  await visit(page, "/reset-password/done?x=1");
  await expect(
    page.getByText("Entra para continuar"),
    'the check for "Entra para continuar" failed',
  ).toBeVisible();
  await signInThroughPage(page, email);
  await expect(page).toHaveURL(/\/reset-password\/done\?x=1$/);
  await expectTitle(page, "Contraseña guardada");
});

test("signing in from an English link returns to that page in English", async ({
  page,
}) => {
  const { email } = await account();
  await visit(page, "/en/reset-password/done?x=1");
  await expect(
    page.getByText("Sign in to continue"),
    'the check for "Sign in to continue" failed',
  ).toBeVisible();
  await signInInEnglish(page, email);
  await expect(page).toHaveURL(/\/en\/reset-password\/done\?x=1$/);
  await expectTitle(page, "Password saved");
});

for (const next of ["https://example.com", "//example.com"]) {
  test(`next=${next} ends at home`, async ({ page }) => {
    const { email } = await account();
    await visit(page, `/sign-in?next=${encodeURIComponent(next)}`);
    await signInThroughPage(page, email);
    await expectHome(page);
    expect(new URL(page.url()).pathname).toBe("/");
  });
}

// AC-5.4 role tests: neither role gets in once deactivated.
for (const role of ["helper", "admin"] as const) {
  test(`a deactivated ${role} is refused`, async ({ page }) => {
    const { email } = await account({ role, active: false });
    await visit(page, "/sign-in");

    await signInThroughPage(page, email, "no-es-esta");
    await expect(wrongText(page)).toBeVisible();

    await signInThroughPage(page, email);
    await expect(page.getByText("Tu cuenta está desactivada")).toBeVisible();
    expect(await authCookies(page)).toEqual([]);
  });
}

test("the deactivated message follows the language", async ({ page }) => {
  const { email } = await account({ active: false });
  await visit(page, "/en/sign-in");
  await signInInEnglish(page, email);
  await expect(page.getByText("Your account is deactivated")).toBeVisible();
  expect(await authCookies(page)).toEqual([]);
});

for (const { prefix, message } of [
  { prefix: "", message: "Cerramos tu sesión" },
  { prefix: "/en", message: "We signed you out" },
]) {
  test(`deactivating ends an open session at ${prefix || "/"}`, async ({
    page,
  }) => {
    const { id, email } = await account();
    await visit(page, "/sign-in");
    await signInThroughPage(page, email);
    await expectHome(page);

    await setActive(id, false);
    await page.goto(prefix || "/");
    await expect(page.getByText(message)).toBeVisible();
    expect(await authCookies(page)).toEqual([]);

    await page.goto("/");
    await expect(page).toHaveURL(/\/sign-in$/);
  });
}

// #18: the signed-in header loses the language switch; sign in keeps it.
test("the language switch is at the top of sign in, above the Lp logo", async ({
  page,
}) => {
  for (const { path, label } of [
    { path: "/sign-in", label: "Idioma" },
    { path: "/en/sign-in", label: "Language" },
  ]) {
    await page.goto(path);
    const language = page.getByRole("navigation", { name: label });
    await expect(language.getByRole("link", { name: "Español" })).toBeVisible();
    await expect(language.getByRole("link", { name: "English" })).toBeVisible();
    const logo = page.getByText("Lp", { exact: true });
    await expect(logo).toBeVisible();

    const top = (await language.boundingBox())!;
    expect(top.y).toBeLessThan(80);
    expect(top.y + top.height).toBeLessThanOrEqual(
      (await logo.boundingBox())!.y,
    );
  }
});

// AC-5.6
test("switching language on sign in keeps the wanted page", async ({
  page,
}) => {
  await visit(page, "/sign-in?next=%2Falgo.txt");
  await page.getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en\/sign-in\?next=%2Falgo\.txt$/);
  await expect(page.getByText("Sign in to continue")).toBeVisible();
});

// AC-5.7
test("still signed in after closing the app, with an expired token", async ({
  page,
  browser,
}) => {
  const { email } = await account();
  await visit(page, "/sign-in");
  await signInThroughPage(page, email);
  await expectHome(page);

  const saved = await page.context().storageState();
  const chunk = saved.cookies.find((c) => /-auth-token(\.0)?$/.test(c.name))!;
  const key = chunk.name.replace(/\.0$/, "");
  const read = async (cookies: typeof saved.cookies) => {
    const value = await combineChunks(
      key,
      (name) => cookies.find((c) => c.name === name)?.value,
    );
    return JSON.parse(stringFromBase64URL(value!.replace("base64-", "")));
  };

  const session = await read(saved.cookies);
  const expired = { ...session, expires_at: 1 };
  const chunks = createChunks(
    key,
    `base64-${stringToBase64URL(JSON.stringify(expired))}`,
  );
  const cookies = [
    ...saved.cookies.filter((c) => !c.name.startsWith(key)),
    ...chunks.map(({ name, value }) => ({ ...chunk, name, value })),
  ];

  // A token issued within the same second would be identical.
  await page.waitForTimeout(1100);
  const context = await browser.newContext({
    storageState: { cookies, origins: saved.origins },
  });
  const reopened = await context.newPage();
  await reopened.goto("/");
  await expect(reopened).toHaveURL(/\/$/);
  await expectHome(reopened);

  const renewed = await context.cookies();
  expect((await read(renewed)).access_token).not.toBe(session.access_token);
  const inDays =
    (renewed.find((c) => c.name === chunk.name)!.expires - Date.now() / 1000) /
    86_400;
  expect(inDays).toBeGreaterThan(300);
  await context.close();
});

test("offline, the button waits for a connection", async ({
  page,
  context,
}) => {
  await visit(page, "/sign-in");
  await openPasswordForm(page);
  const button = page.getByRole("button", { name: "Entrar", exact: true });
  const google = page.getByRole("button", { name: "Continuar con Google" });
  await context.setOffline(true);
  await expect(page.getByText("Sin conexión")).toBeVisible();
  await expect(button).toBeDisabled();
  await expect(google).toBeDisabled();
  await context.setOffline(false);
  await expect(button).toBeEnabled();
  await expect(google).toBeEnabled();
});
