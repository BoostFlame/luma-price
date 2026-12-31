import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

type Props = {
  icon: ReactNode;
  title: string;
  tone?: "info" | "error";
  testId?: string;
  children: ReactNode;
  action?: ReactNode;
  /** `h2` when the page already has its own title. */
  titleAs?: "h1" | "h2";
};

/** A page that only has something to say: a round icon, a title and a text. */
export function MessageCard({
  icon,
  title,
  tone = "info",
  testId,
  children,
  action,
  titleAs: Title = "h1",
}: Props) {
  return (
    <section
      data-testid={testId}
      className="glass flex flex-col items-center gap-3 rounded-2xl px-5 py-9 text-center md:px-6 md:py-14"
    >
      <span
        className={cn(
          "grid size-16 place-items-center rounded-full",
          tone === "error"
            ? "border-destructive bg-card text-destructive border-[1.5px]"
            : "bg-accent text-accent-foreground",
        )}
      >
        {icon}
      </span>
      <Title className="text-[length:var(--text-size-title)] leading-tight font-bold text-balance">
        {title}
      </Title>
      <p className="text-muted-foreground max-w-[34rem] text-balance">
        {children}
      </p>
      {action}
    </section>
  );
}
