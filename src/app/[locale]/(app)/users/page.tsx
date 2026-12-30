import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { UsersIcon } from "@/components/icons";
import { AdminOnly } from "@/components/shell/admin-only";
import { MessageCard } from "@/components/shell/message-card";
import { PageSkeleton } from "@/components/shell/page-states";
import { routing } from "@/i18n/routing";

export default async function UsersPage({
  params,
}: PageProps<"/[locale]/users">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "AdminPages" });

  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdminOnly locale={locale}>
        <MessageCard
          testId="admin-page"
          icon={<UsersIcon size={30} />}
          title={t("usersTitle")}
        >
          {t("usersSoon")}
        </MessageCard>
      </AdminOnly>
    </Suspense>
  );
}
