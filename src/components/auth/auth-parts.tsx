/**
 * Small pieces the auth pages and their client forms share. No server-only
 * imports, so both sides can use them.
 */
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";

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

export function AuthTitle({ children }: { children: ReactNode }) {
  return (
    <h1 className="text-[length:var(--text-size-title)] leading-tight font-bold text-balance">
      {children}
    </h1>
  );
}

export function IconBadge({ children }: { children: ReactNode }) {
  return (
    <div className="bg-accent text-accent-foreground grid size-16 place-items-center rounded-full">
      {children}
    </div>
  );
}

export function TextLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="text-primary focus-visible:outline-ring flex min-h-12 items-center self-center rounded-xl px-3 text-center font-bold focus-visible:outline-[3px]"
    >
      {children}
    </Link>
  );
}
