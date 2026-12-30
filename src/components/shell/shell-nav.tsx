"use client";

import { useTranslations } from "next-intl";

import { HomeIcon, SettingsIcon, UsersIcon } from "@/components/icons";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

import type { NavItem } from "./nav-items";

const ICONS = { home: HomeIcon, users: UsersIcon, settings: SettingsIcon };

type Props = { items: NavItem[]; variant: "top" | "tabs" };

const STYLES = {
  top: {
    nav: "hidden gap-1 md:flex md:max-lg:gap-0",
    link: "min-h-12 gap-2 rounded-2xl px-4 md:max-[59.99rem]:gap-1.5 md:max-[59.99rem]:px-2.5",
    idle: "hover:bg-muted",
    icon: 20,
  },
  tabs: {
    nav: "glass fixed inset-x-5 bottom-[calc(14px+env(safe-area-inset-bottom))] z-30 flex gap-1 rounded-3xl p-1.5 md:hidden",
    link: "min-h-15 min-w-0 flex-1 flex-col justify-center gap-[3px] rounded-[26px] text-[13px] font-bold",
    idle: "",
    icon: 24,
  },
};

/** The page links: in the header from 768 px, a bottom bar on phones. */
export function ShellNav({ items, variant }: Props) {
  const t = useTranslations("Shell");
  const pathname = usePathname();
  if (items.length === 0) return null;
  const style = STYLES[variant];

  return (
    <nav aria-label={t("nav")} className={style.nav}>
      {items.map(({ key, href }) => {
        const Icon = ICONS[key];
        const current = pathname === href;
        return (
          <Link
            key={key}
            href={href}
            aria-current={current ? "page" : undefined}
            className={cn(
              "focus-visible:outline-ring flex items-center font-semibold focus-visible:outline-[3px] focus-visible:outline-offset-2",
              style.link,
              current
                ? "bg-accent text-accent-foreground"
                : cn("text-muted-foreground", style.idle),
            )}
          >
            <Icon size={style.icon} />
            <span>{t(key)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
