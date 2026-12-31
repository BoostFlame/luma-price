import "server-only";

import { redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { isAdmin } from "@/lib/roles";

import { requireAccount, type Account } from "./account";
import { ADMINS_ONLY } from "./paths";

/** The signed-in active Admin, or a redirect. For admin pages and actions. */
export async function requireAdmin(locale: Locale): Promise<Account> {
  const account = await requireAccount(locale);
  if (!isAdmin(account)) return redirect({ href: ADMINS_ONLY, locale });
  return account;
}
