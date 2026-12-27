"use client";

import { useTranslations } from "next-intl";
import { ClockIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { RESET, SIGN_IN } from "@/lib/auth/paths";
import { AuthTitle, IconBadge, TextLink } from "./auth-parts";

/** A reset link that expired, was used already or is incomplete. */
export function ExpiredLinkCard() {
  const t = useTranslations("NewPassword");
  const auth = useTranslations("Auth");

  return (
    <>
      <div
        data-testid="auth-card"
        className="glass flex flex-col gap-4 rounded-3xl p-4.5"
      >
        <IconBadge>
          <ClockIcon size={32} />
        </IconBadge>
        <AuthTitle>{t("expiredTitle")}</AuthTitle>
        <p>{t("expired")}</p>
        <Button
          asChild
          className="min-h-13 rounded-2xl text-center text-[length:var(--text-size-body)] font-bold whitespace-normal"
        >
          <Link href={RESET}>{t("requestAnother")}</Link>
        </Button>
      </div>
      <TextLink href={SIGN_IN}>{auth("backToSignIn")}</TextLink>
    </>
  );
}
