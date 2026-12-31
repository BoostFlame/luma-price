import "server-only";

import {
  isAuthRetryableFetchError,
  type AuthError,
} from "@supabase/supabase-js";
import { io } from "next/cache";
import { cache } from "react";

import { redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { Role } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";

import { SIGN_IN } from "./paths";

export type Account = {
  id: string;
  email: string;
  role: Role;
  active: boolean;
};

type Result =
  | { account: Account }
  | { account: null; reason: "signed-out" | "deactivated" | "unavailable" };

/** A login service problem that says nothing about the session, as in the proxy. */
function isTemporary(error: AuthError) {
  return (
    isAuthRetryableFetchError(error) ||
    error.status === 429 ||
    (error.status ?? 0) >= 500
  );
}

/** Read once per request: the header, the tabs and the page share it. */
const readAccount = cache(async (): Promise<Result> => {
  // Never while Next.js prerenders a page to prefetch it: the login library
  // reads the clock and its requests are cut off, which looks like a failed
  // read and would send a signed-in person to sign in.
  await io();
  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getClaims();
  if (authError && isTemporary(authError)) {
    console.error("auth: login check failed", authError.code);
    return { account: null, reason: "unavailable" };
  }
  if (!auth) return { account: null, reason: "signed-out" };

  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, role, active")
    .eq("id", auth.claims.sub)
    .maybeSingle();
  if (error) {
    console.error("auth: account read failed", error.code);
    return { account: null, reason: "unavailable" };
  }
  if (!data?.active) return { account: null, reason: "deactivated" };
  return { account: data };
});

/** The signed-in person's active account, or a redirect to sign in. */
export async function requireAccount(locale: Locale): Promise<Account> {
  const result = await readAccount();
  if (result.account) return result.account;

  const href =
    result.reason === "signed-out"
      ? SIGN_IN
      : `${SIGN_IN}?reason=${result.reason}`;
  return redirect({ href, locale });
}
