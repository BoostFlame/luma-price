import type { ReactNode } from "react";

import type { Locale } from "@/i18n/routing";
import { requireAdmin } from "@/lib/auth/require-admin";

type Props = { locale: Locale; children: ReactNode };

/**
 * Renders its content only for an active Admin, decided on the server. Every
 * admin page wraps its own content in this: a layout isn't checked again on
 * each move between pages.
 */
export async function AdminOnly({ locale, children }: Props) {
  await requireAdmin(locale);
  return children;
}
