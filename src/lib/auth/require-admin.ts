import "server-only";

import { redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { isAdmin } from "@/lib/roles";

import { requireAccount, type Account, type AccountOptions } from "./account";
import { ADMINS_ONLY } from "./paths";

/** The signed-in active Admin, or a redirect. For admin pages and actions. */
export async function requireAdmin(
  locale: Locale,
  options?: AccountOptions,
): Promise<Account> {
  const account = options
    ? await requireAccount(locale, options)
    : await requireAccount(locale);
  if (!isAdmin(account)) return redirect({ href: ADMINS_ONLY, locale });
  return account;
}
