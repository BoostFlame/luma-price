"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import type { Locale } from "@/i18n/routing";
import type { SignInState } from "@/lib/auth/actions";
import { startGoogle } from "@/lib/auth/google-actions";
import { useOnline } from "@/lib/use-online";
import { AuthCard } from "./auth-parts";
import { GoogleButton } from "./google-button";
import { SignInBanner, type SignInNotice } from "./sign-in-banner";
import { SignInForm, useSignInForm } from "./sign-in-form";

type Props = {
  locale: Locale;
  /** Where to go afterwards, already checked. */
  next: string;
  /** Why the person landed here. */
  initialNotice: SignInNotice;
  /** Whether the email and password backup is on. */
  passwordSignIn: boolean;
};

/** Marks this page, so pressing Back on Google's screen says what happened. */
function markUnfinished() {
  const address = new URL(window.location.href);
  address.searchParams.set("reason", "unfinished");
  window.history.replaceState(null, "", address);
}

/** A form answer as a banner. "invalid" shows on the fields instead. */
function noticeFor(state: SignInState): SignInNotice {
  return state.status === "idle" || state.status === "invalid"
    ? null
    : state.status;
}

export function SignInCard({
  locale,
  next,
  initialNotice,
  passwordSignIn,
}: Props) {
  const t = useTranslations("SignIn");
  const online = useOnline();
  const form = useSignInForm();
  const [open, setOpen] = useState(false);
  const [google, setGoogle] = useState<"idle" | "opening" | "error">("idle");
  // The form answer that no longer counts as the latest attempt.
  const [cleared, setCleared] = useState<SignInState | null>(null);

  // A page the browser brings back as it was would still be "opening".
  useEffect(() => {
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  function clearResults() {
    setCleared(form.state);
    setGoogle("idle");
  }

  async function openGoogle() {
    setCleared(form.state);
    setGoogle("opening");
    try {
      const answer = await startGoogle(next, locale);
      if (answer.status === "ready") {
        markUnfinished();
        window.location.assign(answer.url);
        return;
      }
    } catch {
      // A dropped connection.
    }
    setGoogle("error");
  }

  const answered = form.state !== cleared && form.state.status !== "idle";
  const notice: SignInNotice = answered
    ? noticeFor(form.state)
    : google === "error"
      ? "error"
      : initialNotice;
  const busy = google === "opening" || form.pending;

  return (
    <>
      <AuthCard>
        {(!online || !busy) && <SignInBanner online={online} notice={notice} />}
        <GoogleButton
          opening={google === "opening"}
          offline={!online}
          disabled={form.pending}
          onClick={openGoogle}
        />
        {passwordSignIn && open && (
          <>
            <div className="text-muted-foreground flex items-center gap-3 text-[15px]">
              <span aria-hidden="true" className="bg-border h-px flex-1" />
              {t("orPassword")}
              <span aria-hidden="true" className="bg-border h-px flex-1" />
            </div>
            <SignInForm
              form={form}
              locale={locale}
              next={next}
              online={online}
              disabled={google === "opening"}
            />
          </>
        )}
      </AuthCard>
      {passwordSignIn && (
        <button
          type="button"
          aria-expanded={open}
          disabled={busy}
          onClick={() => {
            setOpen(!open);
            clearResults();
          }}
          className="text-primary focus-visible:outline-ring flex min-h-12 items-center self-center rounded-xl px-3 text-center font-bold focus-visible:outline-[3px]"
        >
          {open ? t("backToGoogle") : t("withPassword")}
        </button>
      )}
      <p className="text-muted-foreground text-center text-[15px]">
        {t("googleHint")}
      </p>
    </>
  );
}
