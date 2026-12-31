import { hasLocale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { AdminOnly } from "@/components/shell/admin-only";
import { PageSkeleton } from "@/components/shell/page-states";
import { UsersPanel } from "@/components/users/users-panel";
import { routing, type Locale } from "@/i18n/routing";
import { requireAdmin } from "@/lib/auth/require-admin";
import { readPeople } from "@/lib/users/people";

async function People({ locale }: { locale: Locale }) {
  const account = await requireAdmin(locale);
  const people = await readPeople();
  return <UsersPanel people={people} ownId={account.id} locale={locale} />;
}

export default async function UsersPage({
  params,
}: PageProps<"/[locale]/users">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return (
    <Suspense fallback={<PageSkeleton tall />}>
      <AdminOnly locale={locale}>
        <People locale={locale} />
      </AdminOnly>
    </Suspense>
  );
}
