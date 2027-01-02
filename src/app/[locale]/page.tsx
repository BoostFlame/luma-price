import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { CatalogErrorBoundary } from "@/components/catalog/catalog-error";
import { CatalogSection } from "@/components/catalog/catalog-section";
import { CatalogSkeleton } from "@/components/catalog/catalog-skeleton";
import { AppShell } from "@/components/shell/app-shell";
import { routing } from "@/i18n/routing";

export default async function HomePage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Catalog" });

  return (
    <AppShell locale={locale}>
      <h1 className="sr-only">{t("title")}</h1>
      <CatalogErrorBoundary>
        <Suspense fallback={<CatalogSkeleton />}>
          <CatalogSection locale={locale} />
        </Suspense>
      </CatalogErrorBoundary>
    </AppShell>
  );
}
