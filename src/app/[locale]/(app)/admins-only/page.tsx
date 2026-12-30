import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { LockIcon } from "@/components/icons";
import { MessageCard } from "@/components/shell/message-card";
import { PageSkeleton } from "@/components/shell/page-states";
import { Button } from "@/components/ui/button";
import { Link, redirect } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";
import { requireAccount } from "@/lib/auth/account";
import { isAdmin } from "@/lib/roles";

/** What a Helper sees after opening an admin address. */
async function Refusal({ locale }: { locale: Locale }) {
  const account = await requireAccount(locale);
  if (isAdmin(account)) return redirect({ href: "/", locale });
  const t = await getTranslations({ locale, namespace: "AdminPages" });

  return (
    <MessageCard
      icon={<LockIcon size={30} />}
      title={t("refusedTitle")}
      action={
        <Button asChild>
          <Link href="/">{t("goHome")}</Link>
        </Button>
      }
    >
      {t("refused")}
    </MessageCard>
  );
}

export default async function AdminsOnlyPage({
  params,
}: PageProps<"/[locale]/admins-only">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return (
    <Suspense fallback={<PageSkeleton />}>
      <Refusal locale={locale} />
    </Suspense>
  );
}
