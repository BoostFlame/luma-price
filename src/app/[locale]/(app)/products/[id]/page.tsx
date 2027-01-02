import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { BackToList } from "@/components/catalog/back-to-list";
import { BoxIcon } from "@/components/icons";
import { MessageCard } from "@/components/shell/message-card";
import { PageSkeleton } from "@/components/shell/page-states";
import { redirect } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { requireAccount } from "@/lib/auth/account";
import { readProductName } from "@/lib/catalog/read-catalog";

type Props = PageProps<"/[locale]/products/[id]">;

// A temporary page until the product detail page (#136).
async function Product({ params }: Pick<Props, "params">) {
  const { locale, id } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  await requireAccount(locale);
  const name = await readProductName(id);
  if (name === null) return redirect({ href: "/", locale });
  const t = await getTranslations({ locale, namespace: "Product" });

  return (
    <MessageCard
      icon={<BoxIcon size={30} />}
      title={name}
      action={<BackToList />}
    >
      {t("soon")}
    </MessageCard>
  );
}

// The address isn't known while prerendering, so it's read inside Suspense.
export default function ProductPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Product params={params} />
    </Suspense>
  );
}
