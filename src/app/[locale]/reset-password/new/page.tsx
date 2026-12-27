import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { AuthCardSkeleton, AuthShell } from "@/components/auth/auth-shell";
import { ExpiredLinkCard } from "@/components/auth/expired-link-card";
import { NewPasswordForm } from "@/components/auth/new-password-form";
import { routing, type Locale } from "@/i18n/routing";
import { NEW_PASSWORD } from "@/lib/auth/paths";

// The address holds a one-time token: keep it out of Referer headers and
// search engines.
export const metadata: Metadata = {
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

type SearchParams = PageProps<"/[locale]/reset-password/new">["searchParams"];

export default async function NewPasswordPage({
  params,
  searchParams,
}: PageProps<"/[locale]/reset-password/new">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return (
    <Suspense
      fallback={
        <AuthShell locale={locale} href={NEW_PASSWORD}>
          <AuthCardSkeleton />
        </AuthShell>
      }
    >
      <NewPassword locale={locale} searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * Opening the page never uses up the link, only saving does, so email scanners
 * that open links can't spoil it.
 */
async function NewPassword({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: SearchParams;
}) {
  const { token_hash: value } = await searchParams;
  const tokenHash = typeof value === "string" ? value : "";

  return (
    <AuthShell
      locale={locale}
      href={
        tokenHash
          ? { pathname: NEW_PASSWORD, query: { token_hash: tokenHash } }
          : NEW_PASSWORD
      }
    >
      {tokenHash ? (
        <NewPasswordForm
          key={tokenHash}
          locale={locale}
          tokenHash={tokenHash}
        />
      ) : (
        <ExpiredLinkCard />
      )}
    </AuthShell>
  );
}
