/**
 * The page addresses that login and roles care about, without a language prefix.
 * Pure and safe to import from browser code.
 */
import { hasLocale } from "next-intl";

import { routing, type Locale } from "@/i18n/routing";

export const SIGN_IN = "/sign-in";
export const RESET = "/reset-password";
export const NEW_PASSWORD = "/reset-password/new";
export const PASSWORD_SAVED = "/reset-password/done";
export const USERS = "/users";
export const SETTINGS = "/settings";
export const ADMINS_ONLY = "/admins-only";

/** Pages anyone can open. Every other page needs an active account. */
const PUBLIC_PATHS: readonly string[] = [SIGN_IN, RESET, NEW_PASSWORD];

/** Splits "/en/sign-in" into the language and the page ("/sign-in"). */
export function splitLocale(pathname: string): {
  locale: Locale;
  path: string;
} {
  const [, first = "", ...rest] = pathname.split("/");
  if (!hasLocale(routing.locales, first)) {
    return { locale: routing.defaultLocale, path: pathname || "/" };
  }
  return { locale: first, path: `/${rest.join("/")}` };
}

export function isPublicPath(path: string): boolean {
  return PUBLIC_PATHS.includes(path.replace(/(?!^)\/+$/, ""));
}

const INTERNAL = "http://internal";

/**
 * Where to go after signing in. Accepts only a path inside the app, so a link
 * can't send a person to another site. Returns it without the language prefix,
 * or "/" when the value isn't safe.
 */
export function safeNextPath(value: unknown): string {
  if (typeof value !== "string") return "/";
  if (!value.startsWith("/") || value.startsWith("//")) return "/";
  // Browsers read "\" as "/" and drop tabs and newlines inside addresses.
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return "/";

  const url = new URL(value, INTERNAL);
  if (url.origin !== INTERNAL) return "/";

  const { path } = splitLocale(url.pathname);
  // Dot segments or a language prefix can leave "//host" behind.
  if (path.startsWith("//") || isPublicPath(path)) return "/";
  return `${path}${url.search}`;
}
