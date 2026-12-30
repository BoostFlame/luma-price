"use server";

import { hasLocale } from "next-intl";
import { cookies, headers } from "next/headers";

import { routing } from "@/i18n/routing";
import { createClient } from "@/lib/supabase/server";

import {
  encodeReturn,
  GOOGLE_RETURN_COOKIE,
  GOOGLE_RETURN_PATH,
} from "./google-return";
import { safeNextPath } from "./paths";

// Never log the address to Google or a token.

export type StartGoogleResult =
  { status: "ready"; url: string } | { status: "error" };

/** The app's own address, as the browser sent it. */
async function appOrigin(): Promise<string | null> {
  const origin = (await headers()).get("origin");
  if (!origin || !URL.canParse(origin)) return null;
  const url = new URL(origin);
  return ["http:", "https:"].includes(url.protocol) ? url.origin : null;
}

/** Prepares a Google sign-in and answers with the address to go to. */
export async function startGoogle(
  next: string,
  locale: string,
): Promise<StartGoogleResult> {
  const origin = await appOrigin();
  if (!origin) return { status: "error" };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${origin}${GOOGLE_RETURN_PATH}`,
      // Always ask which account, as phones can be shared.
      queryParams: { prompt: "select_account" },
      skipBrowserRedirect: true,
    },
  });
  if (error || !data.url) {
    console.error("auth: google sign in failed to start", error?.code);
    return { status: "error" };
  }

  const cookieStore = await cookies();
  cookieStore.set(
    GOOGLE_RETURN_COOKIE,
    encodeReturn({
      next: safeNextPath(next),
      locale: hasLocale(routing.locales, locale)
        ? locale
        : routing.defaultLocale,
    }),
    {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: GOOGLE_RETURN_PATH,
      maxAge: 10 * 60,
    },
  );
  return { status: "ready", url: data.url };
}
