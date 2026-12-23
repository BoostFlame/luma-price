"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { AlertIcon, MailIcon, OfflineIcon } from "@/components/icons";
import { Banner } from "@/components/ui/banner";
import { SubmitButton } from "@/components/ui/submit-button";
import { TextField } from "@/components/ui/text-field";
import type { Locale } from "@/i18n/routing";
import { requestReset, type ResetState } from "@/lib/auth/actions";
import { resetRequestSchema } from "@/lib/auth/schemas";
import { useOnline } from "@/lib/use-online";
import { AuthTitle, IconBadge } from "./auth-parts";
import { useAuthForm } from "./use-auth-form";

const RESEND_SECONDS = 60;

/** Seconds left until `deadline`, ticking once a second. */
function useCountdown(deadline: number) {
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!deadline) return;
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 1000);
    // A page shown again may have missed ticks.
    const first = setTimeout(tick, 0);
    return () => {
      clearInterval(timer);
      clearTimeout(first);
    };
  }, [deadline]);

  if (!deadline) return 0;
  const left = Math.ceil((deadline - now) / 1000);
  return Math.max(0, Math.min(RESEND_SECONDS, left));
}

export function ResetRequestForm({ locale }: { locale: Locale }) {
  const t = useTranslations("ResetPassword");
  const auth = useTranslations("Auth");
  const online = useOnline();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState({ email: "", resendAt: 0 });
  const { state, formAction, pending, onSubmit, errors } =
    useAuthForm<ResetState>({
      action: requestReset,
      schema: resetRequestSchema,
      onAnswer: (answer) => {
        if (answer.status !== "sent") return;
        setSent({
          email: answer.email,
          resendAt: Date.now() + RESEND_SECONDS * 1000,
        });
      },
    });
  const wait = useCountdown(sent.resendAt);

  const banner = !online ? (
    <Banner tone="info" title={auth("offlineTitle")} icon={<OfflineIcon />}>
      {t("offline")}
    </Banner>
  ) : state.status === "error" && !pending ? (
    <Banner tone="error" title={auth("errorTitle")} icon={<AlertIcon />}>
      {auth("error")}
    </Banner>
  ) : null;

  return (
    <form
      action={formAction}
      onSubmit={onSubmit}
      noValidate
      className="contents"
    >
      <input type="hidden" name="locale" value={locale} />
      {sent.email ? (
        <>
          <input type="hidden" name="email" value={sent.email} />
          <IconBadge>
            <MailIcon size={32} />
          </IconBadge>
          <AuthTitle>{t("sentTitle")}</AuthTitle>
          <p role="status">
            {t.rich("sent", {
              email: sent.email,
              strong: (chunks) => (
                <strong className="wrap-anywhere">{chunks}</strong>
              ),
            })}
          </p>
          <p className="text-muted-foreground">{t("sentHint")}</p>
          {banner}
          <SubmitButton
            pending={pending}
            pendingText={t("submitting")}
            offline={!online}
            disabled={wait > 0}
          >
            {wait > 0 ? t("againIn", { seconds: wait }) : t("again")}
          </SubmitButton>
        </>
      ) : (
        <>
          <AuthTitle>{t("title")}</AuthTitle>
          <p className="text-muted-foreground">{t("intro")}</p>
          {banner}
          <TextField
            name="email"
            type="email"
            label={auth("email")}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={pending}
            error={errors.email && auth(errors.email)}
          />
          <SubmitButton
            pending={pending}
            pendingText={t("submitting")}
            offline={!online}
          >
            {t("submit")}
          </SubmitButton>
        </>
      )}
    </form>
  );
}
