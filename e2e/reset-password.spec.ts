import { expect, test, type Page } from "@playwright/test";

import {
  createAccount,
  deleteAccount,
  expectHome,
  recoveryTokenHash,
  signInThroughPage,
  visit,
  type Account,
} from "./support/accounts";

test.use({ storageState: { cookies: [], origins: [] } });

const NEW = "clave-nueva-123";
const created: string[] = [];

async function account(options?: Parameters<typeof createAccount>[0]) {
  const made: Account = await createAccount(options);
  created.push(made.id);
  return made;
}

test.afterEach(async () => {
  while (created.length) await deleteAccount(created.pop()!);
});

async function save(page: Page, password = NEW) {
  await page.getByLabel("Contraseña nueva", { exact: true }).fill(password);
  await page.getByLabel("Repite la contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
}

const linkFor = async (email: string) =>
  `/reset-password/new?token_hash=${await recoveryTokenHash(email)}`;

// AC-5.5
test("a known and an unknown email get the same answer", async ({ page }) => {
  const { email } = await account();
  await page.clock.install();
  for (const who of [email, "nadie@example.com"]) {
    await visit(page, "/reset-password");
    await page.getByLabel("Correo electrónico").fill(who);
    await page.getByRole("button", { name: "Enviar enlace" }).click();
    await expect(page.getByText("Revisa tu correo")).toBeVisible();
    await expect(page.getByText(who)).toBeVisible();

    const again = page.getByRole("button", { name: /Enviar otra vez/ });
    await expect(again).toBeDisabled();
    await page.clock.fastForward(61_000);
    await expect(again).toBeEnabled();
  }
});

test("a new password signs the person in and replaces the old one", async ({
  page,
  context,
}) => {
  const { email } = await account();
  const link = await linkFor(email);

  // Opening the link doesn't use it up.
  await visit(page, link);
  await visit(page, link);
  await save(page);
  await expect(page).toHaveURL(/\/reset-password\/done$/);
  await page.getByRole("link", { name: "Ir al inicio" }).click();
  await expectHome(page);

  await visit(page, link);
  await save(page);
  await expect(page.getByText("Este enlace ya no sirve")).toBeVisible();

  await context.clearCookies();
  await visit(page, "/sign-in");
  await signInThroughPage(page, email);
  await expect(page.getByText("No pudimos entrar")).toBeVisible();
  await signInThroughPage(page, email, NEW);
  await expectHome(page);
});

test("a link without a token is expired", async ({ page }) => {
  await visit(page, "/reset-password/new");
  await expect(page.getByText("Este enlace ya no sirve")).toBeVisible();
});

test("a deactivated account can't use a reset link", async ({ page }) => {
  const { email } = await account({ active: false });
  await visit(page, await linkFor(email));
  await save(page);
  await expect(page).toHaveURL(/\/sign-in\?reason=deactivated$/);
  await expect(page.getByText("Cerramos tu sesión")).toBeVisible();
});

// AC-5.6
test("switching language keeps the reset token", async ({ page }) => {
  await visit(page, "/reset-password/new?token_hash=abc");
  await page.getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en\/reset-password\/new\?token_hash=abc$/);
  await expect(page.getByText("Create your new password")).toBeVisible();
});

for (const { url, title, button } of [
  {
    url: "/reset-password",
    title: "Recupera tu contraseña",
    button: "Enviar enlace",
  },
  {
    url: "/reset-password/new?token_hash=abc",
    title: "Crea tu contraseña nueva",
    button: "Guardar contraseña",
  },
]) {
  test(`offline, ${url} waits for a connection`, async ({ page, context }) => {
    await visit(page, url);
    await expect(page.getByText(title)).toBeVisible();
    await context.setOffline(true);
    await expect(page.getByText("Sin conexión")).toBeVisible();
    await expect(page.getByRole("button", { name: button })).toBeDisabled();
    await context.setOffline(false);
    await expect(page.getByRole("button", { name: button })).toBeEnabled();
  });
}

test("the real reset email leads to the new password page", async ({
  page,
  request,
}) => {
  const inbox = process.env.E2E_MAILPIT_URL;
  test.skip(!inbox, "E2E_MAILPIT_URL is not set: no local email inbox to read");
  const { email } = await account();

  await visit(page, "/reset-password");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByRole("button", { name: "Enviar enlace" }).click();
  await expect(page.getByText("Revisa tu correo")).toBeVisible();

  let id = "";
  await expect
    .poll(async () => {
      const found = await request.get(
        `${inbox}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
      );
      id = (await found.json()).messages?.[0]?.ID ?? "";
      return id;
    })
    .not.toBe("");

  const message = await request.get(`${inbox}/api/v1/message/${id}`);
  const html: string = (await message.json()).HTML;
  expect(html).toContain("Crear contraseña");
  expect(html).toContain("Create password");

  const href = html.match(/href="([^"]*\/reset-password\/new[^"]*)"/)![1];
  const link = new URL(href);
  await visit(page, `${link.pathname}${link.search}`);
  await save(page);
  await expect(page).toHaveURL(/\/reset-password\/done$/);
});
