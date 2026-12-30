import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { routing } from "@/i18n/routing";

export default async function HomePage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Home" });

  return (
    <AppShell locale={locale}>
      <h1 className="text-[length:var(--text-size-title)] leading-tight font-bold text-balance">
        {t("tagline")}
      </h1>
      <p className="text-muted-foreground">{t("comingSoon")}</p>
    </AppShell>
  );
}
