import type { ReactNode } from "react";
import { LocaleSwitcher, type LocaleHref } from "@/components/locale-switcher";
import type { Locale } from "@/i18n/routing";

type ShellProps = {
  locale: Locale;
  /** The current page, for the language switch. */
  href: LocaleHref;
  children: ReactNode;
};

/** The frame of the sign-in and password reset pages. */
export function AuthShell({ locale, href, children }: ShellProps) {
  return (
    <div className="flex flex-1 flex-col px-4.5 pt-3.5 pb-8">
      <div className="form-width flex min-h-13.5 items-center justify-end">
        <LocaleSwitcher locale={locale} href={href} />
      </div>
      <main className="form-width flex flex-1 flex-col justify-center gap-4 py-5">
        {children}
      </main>
    </div>
  );
}

export function AuthCard({ children }: { children: ReactNode }) {
  return (
    <div
      data-testid="auth-card"
      className="glass flex flex-col gap-4 rounded-3xl p-4.5"
    >
      {children}
    </div>
  );
}

/** Shown while the address values are read. */
export function AuthCardSkeleton() {
  return (
    <div aria-hidden="true" className="glass h-72 animate-pulse rounded-3xl" />
  );
}
