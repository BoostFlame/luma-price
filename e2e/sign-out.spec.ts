import { expect, test, type Page } from "@playwright/test";
import { combineChunks, stringFromBase64URL } from "@supabase/ssr";

import {
  admin,
  authCookies,
  createAccount,
  deleteAccount,
  expectHome,
  openAccountMenu,
  signInThroughPage,
  visit,
} from "./support/accounts";

// Signing out ends a real session, so every test here makes its own account and
// starts signed out. The shared Helper and Admin are never signed out.
test.use({ storageState: { cookies: [], origins: [] } });

const created: string[] = [];

async function account() {
  const made = await createAccount();
  created.push(made.id);
  return made;
}

test.afterEach(async () => {
  while (created.length) await deleteAccount(created.pop()!);
});

async function signIn(page: Page, email: string) {
  await visit(page, "/sign-in");
  await signInThroughPage(page, email);
  await expectHome(page);
}

async function accessToken(page: Page): Promise<string> {
  const cookies = await authCookies(page);
  const key = cookies[0].name.replace(/\.\d+$/, "");
  const value = await combineChunks(
    key,
    (name) => cookies.find((c) => c.name === name)?.value,
  );
  return JSON.parse(stringFromBase64URL(value!.replace("base64-", "")))
    .access_token;
}

/** Asks the login service whether the session behind a token still exists. */
async function sessionLives(token: string) {
  const { error } = await admin().auth.getUser(token);
  return error === null;
}

// AC-6.4
test("Sign out shows sign in, removes the session cookies, and / then asks to sign in, in Spanish and English", async ({
  page,
}) => {
  for (const { prefix, signOut, signInUrl } of [
    { prefix: "", signOut: "Cerrar sesión", signInUrl: /\/sign-in$/ },
    { prefix: "/en", signOut: "Sign out", signInUrl: /\/en\/sign-in$/ },
  ]) {
    const { email } = await account();
    await signIn(page, email);
    await visit(page, prefix || "/");

    const menu = await openAccountMenu(page);
    await menu.getByRole("button", { name: signOut }).click();

    await expect(page).toHaveURL(signInUrl);
    await expect.poll(() => authCookies(page)).toEqual([]);
    await page.goto(prefix || "/");
    await expect(page).toHaveURL(signInUrl);
  }
});

test("signing out on one device leaves the same account signed in on another", async ({
  page,
  browser,
}) => {
  const { email } = await account();
  await signIn(page, email);
  const otherContext = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });
  const other = await otherContext.newPage();
  await signIn(other, email);
  const first = await accessToken(page);
  const second = await accessToken(other);

  const menu = await openAccountMenu(page);
  await menu.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);

  expect(await sessionLives(first)).toBe(false);
  expect(await sessionLives(second)).toBe(true);
  await other.goto("/");
  await expect(other).toHaveURL(/\/$/);
  await expectHome(other);
  await otherContext.close();
});
