import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { requireAccount } from "@/lib/auth/account";

import { AccountMenu } from "./account-menu";
import { navItems } from "./nav-items";
import { ShellNav } from "./shell-nav";

/** The glass bar, with the app name. Loading and loaded look the same size. */
async function HeaderBar({
  locale,
  children,
}: {
  locale: Locale;
  children: ReactNode;
}) {
  const t = await getTranslations({ locale, namespace: "Shell" });

  return (
    <header className="glass sticky top-2.5 z-30 mx-2.5 mt-2.5 flex min-h-16 items-center gap-2 rounded-2xl pr-2 pl-4 md:top-3.5 md:mx-[clamp(24px,2.5vw,32px)] md:mt-3.5 md:gap-3.5 md:pr-2.5 md:pl-5.5 md:max-[59.99rem]:gap-2 md:max-[59.99rem]:pl-4.5">
      <Link
        href="/"
        className="focus-visible:outline-ring mr-auto flex min-h-11 items-center rounded-xl text-[1.375rem] font-bold focus-visible:outline-[3px] md:mr-2.5 md:text-[length:var(--text-size-title)] md:max-[59.99rem]:mr-0"
      >
        {t("brand")}
      </Link>
      {children}
    </header>
  );
}

export async function ShellHeader({ locale }: { locale: Locale }) {
  const { email, role } = await requireAccount(locale);

  return (
    <HeaderBar locale={locale}>
      <ShellNav items={navItems(role)} variant="top" />
      <AccountMenu email={email} role={role} locale={locale} />
    </HeaderBar>
  );
}

export function HeaderSkeleton({ locale }: { locale: Locale }) {
  return (
    <HeaderBar locale={locale}>
      <span
        aria-hidden="true"
        className="bg-muted ml-auto size-12 animate-pulse rounded-full"
      />
    </HeaderBar>
  );
}

/** The bottom bar of a phone, with room under the page so it covers nothing. */
export async function ShellTabs({ locale }: { locale: Locale }) {
  const { role } = await requireAccount(locale);
  const items = navItems(role);
  if (items.length === 0) return null;

  return (
    <>
      <div
        aria-hidden="true"
        className="h-[calc(84px+env(safe-area-inset-bottom))] shrink-0 md:hidden"
      />
      <ShellNav items={items} variant="tabs" />
    </>
  );
}
