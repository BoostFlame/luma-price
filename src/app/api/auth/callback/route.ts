import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";

import { redirect } from "@/i18n/navigation";
import { checkActive } from "@/lib/auth/check-active";
import {
  decodeReturn,
  GOOGLE_RETURN_COOKIE,
  GOOGLE_RETURN_PATH,
  googleFailure,
  type SignInReason,
} from "@/lib/auth/google-return";
import { SIGN_IN } from "@/lib/auth/paths";
import { createClient } from "@/lib/supabase/server";

// Never log the code, a token or a raw Supabase message.

const VERIFIER_COOKIE = /^sb-.+-code-verifier(\.\d+)?$/;

/** Exchanges Google's code for a session. Answers why not, when it can't. */
async function signInWithCode(
  code: string | null,
): Promise<SignInReason | null> {
  if (!code) return "unfinished";

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    console.error("auth: google sign in failed", error.code ?? error.status);
    if (isAuthRetryableFetchError(error) || (error.status ?? 0) >= 500) {
      return "unavailable";
    }
    return error.status === 429 ? "many" : "unfinished";
  }

  const account = await checkActive(supabase, data.user.id);
  if (account === "active") return null;
  return account === "deactivated" ? "refused" : "unavailable";
}

/**
 * Where Google sends the person back (#114). src/proxy.ts skips /api, so this
 * checks the account itself.
 */
export async function GET(request: NextRequest) {
  const cookieStore = await cookies();
  const { next, locale } = decodeReturn(
    cookieStore.get(GOOGLE_RETURN_COOKIE)?.value,
  );
  // Used once. The path has to match the one it was saved with.
  cookieStore.set(GOOGLE_RETURN_COOKIE, "", {
    path: GOOGLE_RETURN_PATH,
    maxAge: 0,
  });

  const params = request.nextUrl.searchParams;
  const reason =
    googleFailure(params) ?? (await signInWithCode(params.get("code")));
  if (!reason) return redirect({ href: next, locale });

  // Nothing is left of an attempt that didn't get in. Only the one-time
  // verifiers are removed: opening this address must not end a session.
  for (const { name } of request.cookies.getAll()) {
    if (VERIFIER_COOKIE.test(name)) cookieStore.set(name, "", { maxAge: 0 });
  }

  const query = new URLSearchParams({ reason });
  if (next !== "/") query.set("next", next);
  return redirect({ href: `${SIGN_IN}?${query}`, locale });
}
