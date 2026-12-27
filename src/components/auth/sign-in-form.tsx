"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  AlertIcon,
  ClockIcon,
  LockIcon,
  OfflineIcon,
} from "@/components/icons";
import { Banner } from "@/components/ui/banner";
import { SubmitButton } from "@/components/ui/submit-button";
import { PasswordField, TextField } from "@/components/ui/text-field";
import type { Locale } from "@/i18n/routing";
import { signIn, type SignInState } from "@/lib/auth/actions";
import { signInSchema } from "@/lib/auth/schemas";
import { useOnline } from "@/lib/use-online";
import { useAuthForm } from "./use-auth-form";

export type SignInNotice = "ended" | "unavailable" | "continue" | null;

type Props = {
  locale: Locale;
  /** Where to go afterwards, already checked. */
  next: string;
  /** Why the person landed here. */
  initialNotice: SignInNotice;
};

export function SignInForm({ locale, next, initialNotice }: Props) {
  const t = useTranslations("SignIn");
  const auth = useTranslations("Auth");
  const online = useOnline();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { state, formAction, pending, onSubmit, errors } =
    useAuthForm<SignInState>({
      action: signIn,
      schema: signInSchema,
      // Keep the email, clear the password.
      onAnswer: () => setPassword(""),
    });

  const offlineBanner = (
    <Banner tone="info" title={auth("offlineTitle")} icon={<OfflineIcon />}>
      {t("offline")}
    </Banner>
  );
  const errorBanner = (
    <Banner tone="error" title={auth("errorTitle")} icon={<AlertIcon />}>
      {auth("error")}
    </Banner>
  );

  function banner() {
    if (!online) return offlineBanner;
    switch (state.status) {
      case "wrong":
        return (
          <Banner tone="error" title={t("wrongTitle")} icon={<AlertIcon />}>
            {t("wrong")}
          </Banner>
        );
      case "deactivated":
        return (
          <Banner
            tone="error"
            title={t("deactivatedTitle")}
            icon={<LockIcon />}
          >
            {t("deactivated")}
          </Banner>
        );
      case "many":
        return (
          <Banner tone="error" title={t("manyTitle")} icon={<ClockIcon />}>
            {t("many")}
          </Banner>
        );
      case "error":
        return errorBanner;
      case "invalid":
        return null;
    }
    switch (initialNotice) {
      case "ended":
        return (
          <Banner tone="error" title={t("endedTitle")} icon={<LockIcon />}>
            {t("ended")}
          </Banner>
        );
      case "unavailable":
        return errorBanner;
      case "continue":
        return (
          <Banner tone="info" title={t("continueTitle")} icon={<LockIcon />}>
            {t("continue")}
          </Banner>
        );
      default:
        return null;
    }
  }

  return (
    <form
      action={formAction}
      onSubmit={onSubmit}
      noValidate
      className="contents"
    >
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="next" value={next} />
      {!pending && banner()}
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
      <PasswordField
        name="password"
        label={auth("password")}
        autoComplete="current-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        disabled={pending}
        error={errors.password && auth(errors.password)}
        showText={auth("show")}
        hideText={auth("hide")}
        showLabel={auth("showPassword")}
        hideLabel={auth("hidePassword")}
      />
      <SubmitButton
        pending={pending}
        pendingText={t("submitting")}
        offline={!online}
      >
        {t("submit")}
      </SubmitButton>
    </form>
  );
}
