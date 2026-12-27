import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";

import type { SessionStatus } from "@/lib/auth/access";
import type { Database } from "@/lib/database.types";
import { getPublicEnv } from "@/lib/env";

import { authCookieOptions } from "./cookies";

export type Session = {
  status: SessionStatus;
  /** Cookies the response must set (a renewed or removed session). */
  cookies: { name: string; value: string; options: CookieOptions }[];
  /** Headers that go with those cookies, so no cache keeps them. */
  headers: Record<string, string>;
};

/**
 * Who is asking, for src/proxy.ts. Renews an expired access token and writes the
 * new cookies onto the request, so the page sees them too.
 */
export async function readSession(request: NextRequest): Promise<Session> {
  const env = getPublicEnv();
  const cookies = new Map<string, Session["cookies"][number]>();
  const headers: Record<string, string> = {};
  const originals = new Map(
    request.cookies.getAll().map(({ name, value }) => [name, value]),
  );

  const supabase = createServerClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookieOptions: authCookieOptions,
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, cacheHeaders) {
          for (const cookie of cookiesToSet) {
            request.cookies.set(cookie.name, cookie.value);
            cookies.set(cookie.name, cookie);
          }
          Object.assign(headers, cacheHeaders);
        },
      },
    },
  );

  async function status(): Promise<SessionStatus> {
    // getClaims() checks the token with the login service (or its public key),
    // unlike getSession(), which trusts whatever the cookie says.
    const { data, error } = await supabase.auth.getClaims();
    if (error) {
      const temporary =
        isAuthRetryableFetchError(error) ||
        error.status === 429 ||
        (error.status ?? 0) >= 500;
      return temporary ? "unavailable" : "signed-out";
    }
    if (!data) return "signed-out";

    // Read on every request, so deactivating an account takes effect at once.
    const profile = await supabase
      .from("profiles")
      .select("active")
      .eq("id", data.claims.sub)
      .maybeSingle();
    if (profile.error) {
      return profile.status === 401 ? "signed-out" : "unavailable";
    }
    return profile.data?.active ? "active" : "inactive";
  }

  let result: SessionStatus;
  try {
    result = await status();
  } catch {
    // Refuse entry rather than crash, and keep the cookie for the next try.
    result = "unavailable";
  }

  // The library removes the session on a rate limit. Don't pass that on. A
  // renewed session is still sent, with the removal of its leftover chunks.
  const onlyRemovals = [...cookies.values()].every((cookie) => !cookie.value);
  if (result === "unavailable" && onlyRemovals) {
    for (const name of cookies.keys()) {
      const original = originals.get(name);
      if (original !== undefined) request.cookies.set(name, original);
    }
    cookies.clear();
  }

  return { status: result, cookies: [...cookies.values()], headers };
}
