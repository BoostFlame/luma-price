"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { cameFromList } from "@/lib/catalog/list-view";

/** Goes back to the list as it was, or to the list when opened directly. */
export function BackToList() {
  const t = useTranslations("Product");
  const router = useRouter();

  return (
    <Button
      type="button"
      onClick={() => (cameFromList() ? router.back() : router.push("/"))}
    >
      {t("back")}
    </Button>
  );
}
