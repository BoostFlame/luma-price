"use client";

import { useLocale, useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { canGoBack } from "@/lib/catalog/list-view";

/**
 * Goes back to the list as it was. Opens it instead when the product was opened
 * directly or the language changed since.
 */
export function BackToList() {
  const t = useTranslations("Product");
  const router = useRouter();
  const locale = useLocale();

  return (
    <Button
      type="button"
      onClick={() => (canGoBack(locale) ? router.back() : router.push("/"))}
    >
      {t("back")}
    </Button>
  );
}
