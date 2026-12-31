import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

import { expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import type { Database } from "../../src/lib/database.types";

// Test accounts, made with the service-role key against a LOCAL database only.

export const PASSWORD = "clave-de-prueba";
export const HELPER_STATE = "e2e/.auth/helper.json";
export const HELPER_ID = "e2e/.auth/helper-id.txt";
export const ADMIN_STATE = "e2e/.auth/admin.json";
export const ADMIN_ID = "e2e/.auth/admin-id.txt";

function variable(name: string): string {
  const file = path.resolve(".env.local");
  const fromFile = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  const value = process.env[name] ?? fromFile[name];
  if (!value) {
    throw new Error(
      `${name} is missing. See docs/development/getting-started.md.`,
    );
  }
  return value;
}

export function admin() {
  const url = variable("NEXT_PUBLIC_SUPABASE_URL");
  if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
    throw new Error("The browser tests only run against a local Supabase.");
  }
  return createClient<Database>(url, variable("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export type Account = { id: string; email: string };

export async function createAccount({
  role = "helper",
  active = true,
  fullName,
}: {
  role?: "admin" | "helper";
  active?: boolean;
  fullName?: string;
} = {}): Promise<Account> {
  const email = `e2e-${randomUUID()}@example.com`;
  const service = admin();
  const { data, error } = await service.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
  });
  if (error) throw error;
  const update = await service
    .from("profiles")
    // `object` until the column is in the generated database types.
    .update({
      role,
      active,
      ...((fullName ? { full_name: fullName } : {}) as object),
    })
    .eq("id", data.user.id);
  if (update.error) throw update.error;
  return { id: data.user.id, email };
}

export async function setRole(id: string, role: "admin" | "helper") {
  const { error } = await admin()
    .from("profiles")
    .update({ role })
    .eq("id", id);
  if (error) throw error;
}

/** Gives an account added without a password one, so a test can sign it in. */
export async function setPassword(id: string) {
  const { error } = await admin().auth.admin.updateUserById(id, {
    password: PASSWORD,
  });
  if (error) throw error;
}

export async function readProfileByEmail(email: string) {
  const { data, error } = await admin()
    .from("profiles")
    .select("id, email, role, active")
    .eq("email", email.toLowerCase())
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function deleteAccountByEmail(email: string) {
  const profile = await readProfileByEmail(email);
  if (profile) await deleteAccount(profile.id);
}

export async function setActive(id: string, active: boolean) {
  const { error } = await admin()
    .from("profiles")
    .update({ active })
    .eq("id", id);
  if (error) throw error;
}

export async function deleteAccount(id: string) {
  const { error } = await admin().auth.admin.deleteUser(id);
  if (error) throw error;
}

/** The email of a shared account, from the file that holds its id. */
export async function accountEmail(idFile: string): Promise<string> {
  const { data, error } = await admin().auth.admin.getUserById(
    readFileSync(idFile, "utf8"),
  );
  if (error) throw error;
  return data.user.email!;
}

/** Opens the account menu, in either language, and returns it. */
export async function openAccountMenu(page: Page) {
  await page
    .getByRole("button", { name: /^(Abrir mi cuenta|Open my account): / })
    .click();
  const menu = page.getByRole("dialog");
  await expect(menu).toBeVisible();
  return menu;
}

/** The one-time token that the reset email carries. */
export async function recoveryTokenHash(email: string): Promise<string> {
  const { data, error } = await admin().auth.admin.generateLink({
    type: "recovery",
    email,
  });
  if (error) throw error;
  return data.properties.hashed_token;
}

/** Opens a page and waits until its forms respond. */
export async function visit(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
}

/** Opens the email and password form on sign in, when it is behind its option. */
export async function openPasswordForm(page: Page) {
  const option = page.getByRole("button", {
    name: /^(Entrar con correo y contraseña|Sign in with email and password)$/,
  });
  const email = page.getByLabel(/^(Correo electrónico|Email)$/);
  await expect(option.or(email).first()).toBeVisible();
  if (await option.isVisible()) await option.click();
}

/** Fills and sends the Spanish sign-in form, opening it first if needed. */
export async function signInThroughPage(
  page: Page,
  email: string,
  password = PASSWORD,
) {
  await openPasswordForm(page);
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

export async function expectHome(page: Page) {
  await expect(
    page.getByText("El catálogo de precios llega pronto."),
  ).toBeVisible();
}

// Next.js can repeat the title in a hidden announcer for screen readers, so a search by text can match twice.
export async function expectTitle(page: Page, name: string) {
  await expect(
    page.getByRole("heading", { level: 1, name, exact: true }),
    `the check for the page title "${name}" failed`,
  ).toBeVisible();
}

export async function authCookies(page: Page) {
  const cookies = await page.context().cookies();
  return cookies.filter((cookie) => /^sb-.*-auth-token/.test(cookie.name));
}

export async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}
