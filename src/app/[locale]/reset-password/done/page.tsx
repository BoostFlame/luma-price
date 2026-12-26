import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthTitle, IconBadge } from "@/components/auth/auth-parts";
import { AuthCard, AuthShell } from "@/components/auth/auth-shell";
import { CheckIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { PASSWORD_SAVED } from "@/lib/auth/paths";

export default async function PasswordSavedPage({
  params,
}: PageProps<"/[locale]/reset-password/done">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "NewPassword" });

  return (
    <AuthShell locale={locale} href={PASSWORD_SAVED}>
      <AuthCard>
        <IconBadge>
          <CheckIcon size={32} />
        </IconBadge>
        <AuthTitle>{t("doneTitle")}</AuthTitle>
        <p>{t("done")}</p>
        <Button
          asChild
          className="min-h-13 rounded-2xl text-center text-[length:var(--text-size-body)] font-bold whitespace-normal"
        >
          <Link href="/">{t("goHome")}</Link>
        </Button>
      </AuthCard>
    </AuthShell>
  );
}
