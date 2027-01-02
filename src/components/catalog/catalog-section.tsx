import type { Locale } from "@/i18n/routing";
import { requireAccount } from "@/lib/auth/account";
import { readCatalog } from "@/lib/catalog/read-catalog";

import { CatalogPanel } from "./catalog-panel";

/** Reads the catalog, only for a signed-in person with an active account. */
export async function CatalogSection({ locale }: { locale: Locale }) {
  const account = await requireAccount(locale);
  const catalog = await readCatalog();
  return <CatalogPanel catalog={catalog} role={account.role} locale={locale} />;
}
