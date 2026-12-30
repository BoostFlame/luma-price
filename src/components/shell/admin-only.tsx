import type { ReactNode } from "react";

import { redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { requireAccount } from "@/lib/auth/account";
import { ADMINS_ONLY } from "@/lib/auth/paths";
import { isAdmin } from "@/lib/roles";

type Props = { locale: Locale; children: ReactNode };

/**
 * Renders its content only for an active Admin, decided on the server. Every
 * admin page wraps its own content in this: a layout isn't checked again on
 * each move between pages.
 */
export async function AdminOnly({ locale, children }: Props) {
  const account = await requireAccount(locale);
  if (!isAdmin(account)) return redirect({ href: ADMINS_ONLY, locale });
  return children;
}
