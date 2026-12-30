import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { AuthCardSkeleton, AuthShell } from "@/components/auth/auth-shell";
import { PasswordGate } from "@/components/auth/password-gate";
import { routing } from "@/i18n/routing";
import { RESET } from "@/lib/auth/paths";

/** The three reset pages only open while password sign-in is on (#114). */
export default async function ResetPasswordLayout({
  children,
  params,
}: LayoutProps<"/[locale]/reset-password">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return (
    <Suspense
      fallback={
        <AuthShell locale={locale} href={RESET}>
          <AuthCardSkeleton />
        </AuthShell>
      }
    >
      <PasswordGate locale={locale}>{children}</PasswordGate>
    </Suspense>
  );
}
