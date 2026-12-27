import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { TextLink } from "@/components/auth/auth-parts";
import { AuthCard, AuthShell } from "@/components/auth/auth-shell";
import { ResetRequestForm } from "@/components/auth/reset-request-form";
import { routing } from "@/i18n/routing";
import { RESET, SIGN_IN } from "@/lib/auth/paths";

export default async function ResetPasswordPage({
  params,
}: PageProps<"/[locale]/reset-password">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Auth" });

  return (
    <AuthShell locale={locale} href={RESET}>
      <AuthCard>
        <ResetRequestForm locale={locale} />
      </AuthCard>
      <TextLink href={SIGN_IN}>{t("backToSignIn")}</TextLink>
    </AuthShell>
  );
}
