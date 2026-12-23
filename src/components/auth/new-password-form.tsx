"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { AlertIcon, OfflineIcon } from "@/components/icons";
import { Banner } from "@/components/ui/banner";
import { SubmitButton } from "@/components/ui/submit-button";
import { PasswordField } from "@/components/ui/text-field";
import type { Locale } from "@/i18n/routing";
import { saveNewPassword, type NewPasswordState } from "@/lib/auth/actions";
import { newPasswordSchema } from "@/lib/auth/schemas";
import { useOnline } from "@/lib/use-online";
import { AuthTitle } from "./auth-parts";
import { ExpiredLinkCard } from "./expired-link-card";
import { useAuthForm } from "./use-auth-form";

type Props = { locale: Locale; tokenHash: string };

export function NewPasswordForm({ locale, tokenHash }: Props) {
  const t = useTranslations("NewPassword");
  const auth = useTranslations("Auth");
  const online = useOnline();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const { state, formAction, pending, onSubmit, errors } =
    useAuthForm<NewPasswordState>({
      action: saveNewPassword,
      schema: newPasswordSchema,
    });

  if (state.status === "expired") return <ExpiredLinkCard />;

  const passwordText = {
    showText: auth("show"),
    hideText: auth("hide"),
    showLabel: auth("showPassword"),
    hideLabel: auth("hidePassword"),
  };

  return (
    <div
      data-testid="auth-card"
      className="glass flex flex-col gap-4 rounded-3xl p-4.5"
    >
      <form
        action={formAction}
        onSubmit={onSubmit}
        noValidate
        className="contents"
      >
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="token_hash" value={tokenHash} />
        <AuthTitle>{t("title")}</AuthTitle>
        {!online ? (
          <Banner
            tone="info"
            title={auth("offlineTitle")}
            icon={<OfflineIcon />}
          >
            {t("offline")}
          </Banner>
        ) : (
          state.status === "error" &&
          !pending && (
            <Banner
              tone="error"
              title={auth("errorTitle")}
              icon={<AlertIcon />}
            >
              {auth("error")}
            </Banner>
          )
        )}
        <PasswordField
          {...passwordText}
          name="password"
          label={t("password")}
          hint={t("hint")}
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={pending}
          error={errors.password && auth(errors.password)}
        />
        <PasswordField
          {...passwordText}
          name="repeat"
          label={t("repeat")}
          autoComplete="new-password"
          value={repeat}
          onChange={(event) => setRepeat(event.target.value)}
          disabled={pending}
          error={errors.repeat && auth(errors.repeat)}
        />
        <SubmitButton
          pending={pending}
          pendingText={t("submitting")}
          offline={!online}
        >
          {t("submit")}
        </SubmitButton>
      </form>
    </div>
  );
}
