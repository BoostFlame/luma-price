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

import { AccountUnavailableError } from "./account-unavailable";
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

async function lookUpAccount(
  supabase: Awaited<ReturnType<typeof createClient>>,
): Promise<Result> {
  const { data: auth, error: authError } = await supabase.auth.getClaims();
  if (authError && isTemporary(authError)) {
    console.error("auth: login check failed", authError.code);
    return { account: null, reason: "unavailable" };
  }
  if (!auth) return { account: null, reason: "signed-out" };

  const { data, error, status } = await supabase
    .from("profiles")
    .select("id, email, role, active")
    .eq("id", auth.claims.sub)
    .maybeSingle();
  if (error) {
    console.error("auth: account read failed", error.code);
    // A refused token means there is no session, as in the proxy.
    const reason = status === 401 ? "signed-out" : "unavailable";
    return { account: null, reason };
  }
  if (!data?.active) return { account: null, reason: "deactivated" };
  return { account: data };
}

/** Read once per request: the header, the tabs and the page share it. */
const readAccount = cache(async (): Promise<Result> => {
  // Never while Next.js prerenders a page to prefetch it: the login library
  // reads the clock and its requests are cut off, which looks like a failed
  // read and would send a signed-in person to sign in.
  await io();
  const writes: { removal: boolean; write: () => void }[] = [];
  const supabase = await createClient((cookies, write) => {
    writes.push({ removal: cookies.every(({ value }) => !value), write });
  });
  const result = await lookUpAccount(supabase);

  // The library removes the session on a rate limit, and an action can pass
  // that on to the phone. Drop it, as src/lib/supabase/proxy.ts does (#129).
  const unavailable = !result.account && result.reason === "unavailable";
  if (!unavailable || writes.some(({ removal }) => !removal)) {
    for (const { write } of writes) write();
  }
  return result;
});

export type AccountOptions = {
  /** The page a server action was called from. Leave out for a page visit. */
  savingOn?: string;
};

/** Signs this device out. The sign-in page still opens if it fails. */
async function endSession() {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) console.error("auth: sign out failed", error.code);
}

/**
 * The signed-in person's active account, or a redirect to sign in. An action
 * gets `AccountUnavailableError` instead when the account can't be checked, so
 * its form keeps what was typed (#129).
 */
export async function requireAccount(
  locale: Locale,
  { savingOn }: AccountOptions = {},
): Promise<Account> {
  const result = await readAccount();
  if (result.account) return result.account;

  let href =
    result.reason === "signed-out"
      ? SIGN_IN
      : `${SIGN_IN}?reason=${result.reason}`;
  if (savingOn) {
    if (result.reason === "unavailable") throw new AccountUnavailableError();
    // The proxy lets the save through, so the session is ended here.
    if (result.reason === "deactivated") await endSession();
    else href = `${SIGN_IN}?${new URLSearchParams({ next: savingOn })}`;
  }
  return redirect({ href, locale });
}
