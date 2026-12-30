"use client";

import { useTranslations } from "next-intl";

import { AlertIcon, OfflineIcon } from "@/components/icons";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { useOnline } from "@/lib/use-online";

import { MessageCard } from "./message-card";

export function PageSkeleton() {
  const t = useTranslations("Shell");
  return (
    <div role="status" aria-label={t("loading")} className="grid gap-4">
      {[0, 1, 2].map((row) => (
        <div key={row} className="glass h-21 animate-pulse rounded-2xl" />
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
  if (useOnline()) return null;
  return (
    <Banner tone="info" title={t("offlineTitle")} icon={<OfflineIcon />}>
      {t("offline")}
    </Banner>
  );
}
