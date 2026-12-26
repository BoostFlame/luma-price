import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type Props = {
  tone: "info" | "error";
  title: string;
  icon: ReactNode;
  children: ReactNode;
};

export function Banner({ tone, title, icon, children }: Props) {
  const error = tone === "error";
  return (
    <div
      role={error ? "alert" : "status"}
      className={cn(
        "flex gap-3 rounded-2xl px-4 py-3.5 text-base",
        error
          ? "border-destructive bg-card text-foreground border-[1.5px]"
          : "bg-accent text-accent-foreground",
      )}
    >
      <span className={cn("mt-px shrink-0", error && "text-destructive")}>
        {icon}
      </span>
      <div>
        <strong className={cn("block", error && "text-destructive")}>
          {title}
        </strong>
        {children}
      </div>
    </div>
  );
}
