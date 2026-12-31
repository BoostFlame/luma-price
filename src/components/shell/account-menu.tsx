"use client";

import { useTranslations } from "next-intl";
import { unstable_rethrow, useSearchParams } from "next/navigation";
import { Dialog } from "radix-ui";
import {
  startTransition,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  AlertIcon,
  CloseIcon,
  DeviceIcon,
  MoonIcon,
  SignOutIcon,
  SunIcon,
} from "@/components/icons";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { SegmentedChoice } from "@/components/ui/segmented-choice";
import { Spinner } from "@/components/ui/submit-button";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";
import { signOut } from "@/lib/auth/actions";
import { markReopenMenu, takeReopenMenu } from "@/lib/reopen-menu";
import type { Role } from "@/lib/roles";
import { useOnline } from "@/lib/use-online";
import { useTheme } from "@/lib/use-theme";
import { cn } from "@/lib/utils";

type Props = { email: string; role: Role; locale: Locale };

const AVATAR =
  "bg-accent text-accent-foreground grid size-12 shrink-0 place-items-center rounded-full text-lg font-bold";

/** A long address wraps before "." and "@" rather than in the middle of a word. */
function Email({ value }: { value: string }) {
  return value.split(/(?=[.@])/).map((part, index) => (
    <span key={index}>
      {index > 0 && <wbr />}
      {part}
    </span>
  ));
}

/** The account button and its menu: who, language, theme and Sign out. */
export function AccountMenu({ email, role, locale }: Props) {
  const t = useTranslations("Shell");
  const names = useTranslations("LocaleSwitcher");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const online = useOnline();
  const [theme, setTheme] = useTheme();
  const [open, setOpen] = useState(false);
  const [reopened, setReopened] = useState(false);
  const [status, setStatus] = useState<"idle" | "busy" | "failed">("idle");
  const currentLanguage = useRef<HTMLInputElement>(null);
  const initial = email.charAt(0).toUpperCase();
  const busy = status === "busy";
  const unavailable = busy || !online;

  // Next.js hides a page it leaves and keeps its state. Come back to it closed.
  useLayoutEffect(
    () => () => {
      setOpen(false);
      setStatus("idle");
    },
    [],
  );

  // Open again after a language change. The timer lets React's development
  // double run cancel the first attempt before it uses up the note.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!takeReopenMenu()) return;
      setReopened(true);
      setOpen(true);
    });
    return () => clearTimeout(timer);
  }, [locale]);

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) setReopened(false);
    else if (status === "failed") setStatus("idle");
  }

  function changeLanguage(next: Locale) {
    markReopenMenu();
    const query = Object.fromEntries(searchParams);
    router.replace({ pathname, query }, { locale: next });
  }

  function leave() {
    if (busy || !online) return;
    setStatus("busy");
    startTransition(async () => {
      try {
        const result = await signOut(locale);
        if (result?.status === "error") setStatus("failed");
      } catch (error) {
        // A redirect to sign in arrives as an error that Next.js must see.
        unstable_rethrow(error);
        setStatus("failed");
      }
    });
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger
        aria-label={t("openAccount", { email })}
        className={cn(
          AVATAR,
          "border-primary focus-visible:outline-ring ml-auto cursor-pointer border-[1.5px] focus-visible:outline-[3px] focus-visible:outline-offset-2",
        )}
      >
        {initial}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="bg-scrim fixed inset-0 z-40 md:bg-transparent" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            if (!reopened) return;
            event.preventDefault();
            currentLanguage.current?.focus();
          }}
          className={cn(
            "glass fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-3xl px-4.5 pt-2.5 pb-[calc(22px+env(safe-area-inset-bottom))]",
            "md:top-22 md:right-[clamp(24px,2.5vw,32px)] md:bottom-auto md:left-auto md:max-h-[calc(100dvh-104px)] md:w-95 md:rounded-2xl md:px-5 md:pt-3.5 md:pb-5",
            !reopened && "animate-sheet-up md:animate-menu-drop",
          )}
        >
          <div
            aria-hidden="true"
            className="bg-input mx-auto mb-1.5 h-[5px] w-10 rounded-full md:hidden"
          />
          <div className="mb-2 flex items-center justify-between">
            <Dialog.Title className="text-[length:var(--text-size-title)] font-bold">
              {t("account")}
            </Dialog.Title>
            <Dialog.Close
              aria-label={t("close")}
              className="focus-visible:outline-ring -mr-2 grid size-12 cursor-pointer place-items-center rounded-full focus-visible:outline-[3px]"
            >
              <CloseIcon />
            </Dialog.Close>
          </div>

          <div className="border-border flex items-center gap-3.5 border-b pb-4.5">
            <span aria-hidden="true" className={AVATAR}>
              {initial}
            </span>
            <div className="min-w-0">
              <p className="font-bold wrap-anywhere">
                <Email value={email} />
              </p>
              <span className="bg-accent text-accent-foreground mt-1.5 inline-block rounded-full px-3 py-[3px] text-sm font-bold">
                {t(role)}
              </span>
            </div>
          </div>

          <div className="my-4.5 grid gap-4.5">
            <SegmentedChoice
              name="language"
              legend={names("label")}
              value={locale}
              options={routing.locales.map((value) => ({
                value,
                label: names(value),
                lang: value,
              }))}
              onChange={changeLanguage}
              disabled={!online}
              hint={online ? undefined : t("languageOffline")}
              checkedRef={currentLanguage}
            />
            <SegmentedChoice
              name="theme"
              legend={t("theme")}
              value={theme}
              options={[
                {
                  value: "light",
                  label: t("light"),
                  icon: <SunIcon size={22} />,
                },
                {
                  value: "dark",
                  label: t("dark"),
                  icon: <MoonIcon size={22} />,
                },
                {
                  value: "system",
                  label: t("system"),
                  icon: <DeviceIcon size={22} />,
                },
              ]}
              onChange={setTheme}
              hint={t(theme === "system" ? "themeSystem" : "themeFixed")}
            />
          </div>

          {status === "failed" && (
            <div className="mb-3.5">
              <Banner
                tone="error"
                title={t("signOutFailedTitle")}
                icon={<AlertIcon />}
              >
                {t("signOutFailed")}
              </Banner>
            </div>
          )}
          {/* aria-disabled, not disabled: the button keeps the focus. */}
          {/* The outline look is `glass`, which would beat the grey classes. */}
          <Button
            type="button"
            variant={unavailable ? "secondary" : "outline"}
            onClick={leave}
            aria-disabled={unavailable || undefined}
            aria-busy={busy || undefined}
            className={cn(
              "min-h-13 w-full gap-2.5 rounded-2xl",
              unavailable &&
                "bg-muted text-muted-foreground border-border hover:bg-muted cursor-default border shadow-none active:scale-100",
            )}
          >
            {busy ? <Spinner /> : <SignOutIcon size={20} />}
            {busy ? t("signingOut") : t("signOut")}
          </Button>
          {!online && (
            <p className="text-muted-foreground mt-2 text-center text-[15px]">
              {t("signOutOffline")}
            </p>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
