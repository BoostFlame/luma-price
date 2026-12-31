import { SETTINGS, USERS } from "@/lib/auth/paths";
import type { Role } from "@/lib/roles";

export type NavItem = { key: "home" | "users" | "settings"; href: string };

/**
 * The pages the navigation links to. A Helper has only the home page, so there
 * is nothing to navigate between. Hiding links is not the guard: see AdminOnly.
 */
export function navItems(role: Role): NavItem[] {
  if (role !== "admin") return [];
  return [
    { key: "home", href: "/" },
    { key: "users", href: USERS },
    { key: "settings", href: SETTINGS },
  ];
}
