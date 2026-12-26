import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { routing } from "@/i18n/routing";

export default async function HomePage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Home" });

  return (
    <main className="flex flex-1 flex-col px-4.5 pt-3.5 pb-8 md:px-[clamp(24px,2.5vw,32px)]">
      <header className="flex min-h-13.5 flex-col items-start gap-4 md:flex-row md:items-center md:justify-between">
        <h1 className="text-[length:var(--text-size-title)] leading-tight font-bold">
          {t("title")}
        </h1>
        <LocaleSwitcher locale={locale} />
      </header>
      <div className="grid flex-1 content-start gap-4 py-5 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] xl:grid-cols-2">
        <p className="text-lg md:text-[17px]">{t("tagline")}</p>
        <p className="text-muted-foreground">{t("comingSoon")}</p>
      </div>
    </main>
  );
}
