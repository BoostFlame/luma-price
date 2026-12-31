"use client";

import { useTranslations } from "next-intl";

import { AlertIcon, OfflineIcon } from "@/components/icons";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { usePathname } from "@/i18n/navigation";
import { useOnline } from "@/lib/use-online";
import { cn } from "@/lib/utils";

import { MessageCard } from "./message-card";

/** `tall` for the Users list: higher rows, in the list's columns. */
export function PageSkeleton({ tall = false }: { tall?: boolean }) {
  const t = useTranslations("Shell");
  return (
    <div
      role="status"
      aria-label={t("loading")}
      className={cn(
        "grid gap-4",
        tall && "md:grid-cols-[repeat(auto-fill,minmax(340px,1fr))]",
      )}
    >
      {[0, 1, 2].map((row) => (
        <div
          key={row}
          className={cn(
            "glass animate-pulse rounded-2xl",
            tall ? "h-[110px]" : "h-21",
          )}
        />
      ))}
    </div>
  );
}

export function PageError({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations("Shell");
  return (
    <div role="alert">
      <MessageCard
        tone="error"
        icon={<AlertIcon size={30} />}
        title={t("errorTitle")}
        action={
          <Button type="button" onClick={onRetry}>
            {t("retry")}
          </Button>
        }
      >
        {t("error")}
      </MessageCard>
    </div>
  );
}

export function OfflineBanner() {
  const t = useTranslations("Shell");
  const users = useTranslations("Users");
  const pathname = usePathname();
  if (useOnline()) return null;
  const onUsers = pathname === "/users";
  return (
    // The Users design sets its notices tighter than the shared banner.
    <div className={cn(onUsers && "[&>[role=status]]:leading-[1.35]")}>
      <Banner tone="info" title={t("offlineTitle")} icon={<OfflineIcon />}>
        {onUsers ? users("offline") : t("offline")}
      </Banner>
    </div>
  );
}
