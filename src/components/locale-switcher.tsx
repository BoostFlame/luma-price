import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";

type Props = { locale: Locale };

/** Links to the current page in each supported language. */
export async function LocaleSwitcher({ locale }: Props) {
  const t = await getTranslations({ locale, namespace: "LocaleSwitcher" });

  return (
    <nav aria-label={t("label")} className="flex gap-1">
      {routing.locales.map((target) => (
        <Button
          key={target}
          asChild
          size="lg"
          variant={target === locale ? "default" : "ghost"}
        >
          <Link
            href="/"
            locale={target}
            aria-current={target === locale ? "true" : undefined}
          >
            {t(target)}
          </Link>
        </Button>
      ))}
    </nav>
  );
}
