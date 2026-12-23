import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";
import { cn } from "@/lib/utils";

export type LocaleHref =
  string | { pathname: string; query: Record<string, string> };

type Props = {
  locale: Locale;
  /** The current page, so switching language stays on it. */
  href?: LocaleHref;
};

/** Links to the current page in each supported language. */
export async function LocaleSwitcher({ locale, href = "/" }: Props) {
  const t = await getTranslations({ locale, namespace: "LocaleSwitcher" });

  return (
    <nav
      aria-label={t("label")}
      className="glass ml-auto flex rounded-full p-1"
    >
      {routing.locales.map((target) => (
        <Link
          key={target}
          href={href}
          locale={target}
          lang={target}
          aria-current={target === locale ? "true" : undefined}
          className={cn(
            "focus-visible:outline-ring flex min-h-11 items-center rounded-full px-4 text-[15px] font-semibold focus-visible:outline-[3px] focus-visible:outline-offset-2 max-[379px]:px-2.5",
            target === locale && "bg-primary text-primary-foreground",
          )}
        >
          {t(target)}
        </Link>
      ))}
    </nav>
  );
}
