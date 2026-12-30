/**
 * What happens on the way back from Google (#114). Pure helpers, safe to import
 * anywhere.
 */
import { z } from "zod";

import { routing, type Locale } from "@/i18n/routing";

import { safeNextPath } from "./paths";

const REASONS = [
  "deactivated",
  "unavailable",
  "refused",
  "no-access",
  "unfinished",
  "many",
] as const;

/** Why the sign-in page is shown, as written in its `reason` value. */
export type SignInReason = (typeof REASONS)[number];

export function parseReason(value: unknown): SignInReason | null {
  return REASONS.find((reason) => reason === value) ?? null;
}

/** The reason for the error values Supabase adds to the return address. */
export function googleFailure(params: URLSearchParams): SignInReason | null {
  if (!params.has("error")) return null;
  switch (params.get("error_code")) {
    case "signup_disabled":
      return "no-access";
    case "user_banned":
      return "refused";
    case "over_request_rate_limit":
      return "many";
    default:
      return "unfinished";
  }
}

/** The cookie that remembers the wanted page while the person is at Google. */
export const GOOGLE_RETURN_COOKIE = "google-sign-in";
export const GOOGLE_RETURN_PATH = "/api/auth/callback";

/** Longer pages would not fit in a cookie. */
const MAX_NEXT_LENGTH = 2000;

type Return = { next: string; locale: Locale };

const returnSchema = z.object({
  next: z.string(),
  locale: z.enum(routing.locales),
});

function safeReturn({ next, locale }: Return): Return {
  const safe = safeNextPath(next);
  return { next: safe.length > MAX_NEXT_LENGTH ? "/" : safe, locale };
}

export function encodeReturn(value: Return): string {
  return JSON.stringify(safeReturn(value));
}

export function decodeReturn(value: string | undefined): Return {
  const home: Return = { next: "/", locale: routing.defaultLocale };
  if (!value) return home;
  try {
    const parsed = returnSchema.safeParse(JSON.parse(value));
    return parsed.success ? safeReturn(parsed.data) : home;
  } catch {
    return home;
  }
}
