import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { TextLink } from "@/components/auth/auth-parts";
import {
  AuthCard,
  AuthCardSkeleton,
  AuthShell,
} from "@/components/auth/auth-shell";
import { SignInForm, type SignInNotice } from "@/components/auth/sign-in-form";
import { routing, type Locale } from "@/i18n/routing";
import { RESET, safeNextPath, SIGN_IN } from "@/lib/auth/paths";

type SearchParams = PageProps<"/[locale]/sign-in">["searchParams"];

export default async function SignInPage({
  params,
  searchParams,
}: PageProps<"/[locale]/sign-in">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return (
    <Suspense
      fallback={
        <AuthShell locale={locale} href={SIGN_IN}>
          <AuthCardSkeleton />
        </AuthShell>
      }
    >
      <SignIn locale={locale} searchParams={searchParams} />
    </Suspense>
  );
}

/** The part that depends on the address: `next` and `reason`. */
async function SignIn({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: SearchParams;
}) {
  const query = await searchParams;
  const next = safeNextPath(query.next);
  const reason =
    query.reason === "deactivated" || query.reason === "unavailable"
      ? query.reason
      : null;
  const notice: SignInNotice =
    reason === "deactivated"
      ? "ended"
      : (reason ?? (next === "/" ? null : "continue"));
  const t = await getTranslations({ locale, namespace: "SignIn" });

  // Switching language keeps why the person is here and where they go next.
  const keep: Record<string, string> = {};
  if (next !== "/") keep.next = next;
  if (reason) keep.reason = reason;

  return (
    <AuthShell locale={locale} href={{ pathname: SIGN_IN, query: keep }}>
      <div className="mb-2 text-center">
        <div
          aria-hidden="true"
          className="text-primary-foreground mx-auto mb-2.5 grid size-19 place-items-center rounded-3xl bg-linear-135 from-(--logo-from) to-(--primary) text-[2rem] font-extrabold shadow-(--glass-shadow)"
        >
          Lp
        </div>
        <h1 className="text-[2rem] leading-tight font-bold tracking-tight">
          LumaPrice
        </h1>
      </div>
      <AuthCard>
        <SignInForm locale={locale} next={next} initialNotice={notice} />
      </AuthCard>
      <TextLink href={RESET}>{t("forgot")}</TextLink>
      <p className="text-muted-foreground text-center text-[15px]">
        {t("accounts")}
      </p>
    </AuthShell>
  );
}
