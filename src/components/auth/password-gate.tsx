import { connection } from "next/server";
import type { ReactNode } from "react";

import { redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { SIGN_IN } from "@/lib/auth/paths";
import { passwordSignIn } from "@/lib/supabase/password-sign-in";

/** Leads to sign in unless email and password sign-in is on (#114). */
export async function PasswordGate({
  locale,
  children,
}: {
  locale: Locale;
  children: ReactNode;
}) {
  // Asked on each visit, never while the page is built.
  await connection();
  if ((await passwordSignIn()) !== "on") {
    return redirect({ href: SIGN_IN, locale });
  }
  return children;
}
