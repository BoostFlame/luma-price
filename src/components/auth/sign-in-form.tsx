"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { SubmitButton } from "@/components/ui/submit-button";
import { PasswordField, TextField } from "@/components/ui/text-field";
import type { Locale } from "@/i18n/routing";
import { signIn, type SignInState } from "@/lib/auth/actions";
import { signInSchema } from "@/lib/auth/schemas";
import { useAuthForm } from "./use-auth-form";

/**
 * The email and password form's state. It lives with the card, so an answer
 * stays on screen next to the Google button.
 */
export function useSignInForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const form = useAuthForm<SignInState>({
    action: signIn,
    schema: signInSchema,
    // Keep the email, clear the password.
    onAnswer: () => setPassword(""),
  });
  return { ...form, email, setEmail, password, setPassword };
}

type Props = {
  form: ReturnType<typeof useSignInForm>;
  locale: Locale;
  /** Where to go afterwards, already checked. */
  next: string;
  online: boolean;
  /** True while Google is opening. */
  disabled: boolean;
};

export function SignInForm({ form, locale, next, online, disabled }: Props) {
  const t = useTranslations("SignIn");
  const auth = useTranslations("Auth");
  const { formAction, pending, onSubmit, errors } = form;

  return (
    <form
      action={formAction}
      onSubmit={onSubmit}
      noValidate
      className="contents"
    >
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="next" value={next} />
      <TextField
        name="email"
        type="email"
        label={auth("email")}
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        value={form.email}
        onChange={(event) => form.setEmail(event.target.value)}
        disabled={pending}
        error={errors.email && auth(errors.email)}
      />
      <PasswordField
        name="password"
        label={auth("password")}
        autoComplete="current-password"
        value={form.password}
        onChange={(event) => form.setPassword(event.target.value)}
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
        disabled={disabled}
      >
        {t("submit")}
      </SubmitButton>
    </form>
  );
}
