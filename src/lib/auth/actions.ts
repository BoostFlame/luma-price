"use server";

import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { hasLocale } from "next-intl";

import { redirect } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";
import { passwordSignIn } from "@/lib/supabase/password-sign-in";
import { createClient } from "@/lib/supabase/server";

import { checkActive } from "./check-active";
import { PASSWORD_SAVED, safeNextPath, SIGN_IN } from "./paths";
import {
  fieldErrors,
  newPasswordSchema,
  resetRequestSchema,
  signInSchema,
  tokenHashSchema,
  type FieldErrors,
} from "./schemas";

// Never return or log a password, a token or a raw Supabase message.

export type SignInState =
  | { status: "idle" | "wrong" | "deactivated" | "many" | "error" }
  | { status: "invalid"; errors: FieldErrors };

export type ResetState =
  | { status: "idle" | "error" }
  | { status: "sent"; email: string }
  | { status: "invalid"; errors: FieldErrors };

export type NewPasswordState =
  | { status: "idle" | "expired" | "error" }
  | { status: "invalid"; errors: FieldErrors };

export type SignOutState = { status: "idle" | "error" };

function toLocale(value: unknown): Locale {
  return hasLocale(routing.locales, value) ? value : routing.defaultLocale;
}

function localeFrom(formData: FormData): Locale {
  return toLocale(formData.get("locale"));
}

/** Back to sign in, when password sign-in is off (#114). */
function toSignIn(locale: Locale, next = "/") {
  const href =
    next === "/" ? SIGN_IN : `${SIGN_IN}?${new URLSearchParams({ next })}`;
  return redirect({ href, locale });
}

export async function signIn(
  _previous: SignInState,
  formData: FormData,
): Promise<SignInState> {
  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { status: "invalid", errors: fieldErrors(parsed.error) };
  }

  const locale = localeFrom(formData);
  const next = safeNextPath(formData.get("next"));
  const setting = await passwordSignIn();
  if (setting === "off") return toSignIn(locale, next);
  if (setting === "unknown") return { status: "error" };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    // Turned off between the check above and this call.
    if (error.code === "email_provider_disabled") {
      return toSignIn(locale, next);
    }
    if (error.status === 429) return { status: "many" };
    if (isAuthRetryableFetchError(error) || (error.status ?? 0) >= 500) {
      console.error("auth: sign in failed", error.code);
      return { status: "error" };
    }
    // The same answer for a wrong email and a wrong password (AC-5.2).
    return { status: "wrong" };
  }

  const account = await checkActive(supabase, data.user.id);
  if (account !== "active") return { status: account };

  return redirect({ href: next, locale });
}

/** Ends this device's session only. Other devices stay signed in. */
export async function signOut(locale: unknown): Promise<SignOutState> {
  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) {
      console.error("auth: sign out failed", error.code);
      return { status: "error" };
    }
  } catch (error) {
    console.error("auth: sign out failed", (error as { code?: string }).code);
    return { status: "error" };
  }
  return redirect({ href: SIGN_IN, locale: toLocale(locale) });
}

export async function requestReset(
  _previous: ResetState,
  formData: FormData,
): Promise<ResetState> {
  const parsed = resetRequestSchema.safeParse({
    email: formData.get("email"),
  });
  if (!parsed.success) {
    return { status: "invalid", errors: fieldErrors(parsed.error) };
  }

  const setting = await passwordSignIn();
  if (setting === "off") return toSignIn(localeFrom(formData));
  if (setting === "unknown") return { status: "error" };

  const supabase = await createClient();
  // No redirect address: the email template builds the link from the Site URL.
  const { error } = await supabase.auth.resetPasswordForEmail(
    parsed.data.email,
  );
  if (error) {
    console.error("auth: reset email failed", error.code ?? error.status);
    // Only problems that would happen for any address are shown. Anything else
    // would tell a stranger which emails have an account.
    if (
      isAuthRetryableFetchError(error) ||
      error.code === "over_request_rate_limit"
    ) {
      return { status: "error" };
    }
  }
  return { status: "sent", email: parsed.data.email };
}

export async function saveNewPassword(
  _previous: NewPasswordState,
  formData: FormData,
): Promise<NewPasswordState> {
  // Checked before the link is used up, so a typo doesn't waste it.
  const parsed = newPasswordSchema.safeParse({
    password: formData.get("password"),
    repeat: formData.get("repeat"),
  });
  if (!parsed.success) {
    return { status: "invalid", errors: fieldErrors(parsed.error) };
  }
  const tokenHash = tokenHashSchema.safeParse(formData.get("token_hash"));
  if (!tokenHash.success) return { status: "expired" };
  const locale = localeFrom(formData);
  const setting = await passwordSignIn();
  if (setting === "off") return toSignIn(locale);
  if (setting === "unknown") return { status: "error" };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({
    type: "recovery",
    token_hash: tokenHash.data,
  });
  if (error || !data.user) {
    // A network problem or a rate limit says nothing about the link.
    const temporary =
      error && (isAuthRetryableFetchError(error) || error.status === 429);
    return { status: temporary ? "error" : "expired" };
  }

  const account = await checkActive(supabase, data.user.id);
  if (account === "error") return { status: "error" };
  if (account === "deactivated") {
    return redirect({ href: `${SIGN_IN}?reason=deactivated`, locale });
  }

  const { error: updateError } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });
  if (updateError && updateError.code !== "same_password") {
    console.error("auth: password update failed", updateError.code);
    await supabase.auth.signOut({ scope: "local" });
    return { status: "error" };
  }

  return redirect({ href: PASSWORD_SAVED, locale });
}
