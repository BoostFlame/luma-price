"use client";

import { useTranslations } from "next-intl";
import { useLayoutEffect, useRef } from "react";

import type { Category } from "@/lib/catalog/product";
import { useWide } from "@/lib/use-wide";
import { cn } from "@/lib/utils";

type Props = {
  categories: Category[];
  counts: Record<string, number>;
  total: number;
  picked: string | null;
  onPick: (categoryId: string | null) => void;
};

// The width of the faded end of the row on phones.
const FADE = 24;

/** One line that scrolls sideways on a phone; it wraps from 768 px. */
export function CategoryChips({
  categories,
  counts,
  total,
  picked,
  onPick,
}: Props) {
  const t = useTranslations("Catalog");
  const wide = useWide();
  const row = useRef<HTMLDivElement>(null);
  const shown = useRef(false);

  // Only the row scrolls, never the page. Without animation when the list first
  // shows, and under reduced motion.
  useLayoutEffect(() => {
    const box = row.current;
    const chip = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!box || !chip || !box.scrollTo) return;
    const calm =
      !shown.current ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    shown.current = true;
    box.scrollTo({
      left: chip.offsetLeft - (box.clientWidth - FADE - chip.offsetWidth) / 2,
      behavior: calm ? "instant" : "smooth",
    });
  }, [picked, wide]);

  const chips = [
    { id: null, name: t("all"), count: total },
    ...categories.map(({ id, name }) => ({ id, name, count: counts[id] })),
  ];

  return (
    <div
      ref={row}
      role="group"
      aria-label={t("categories")}
      className="relative -my-1.5 -ml-4.5 flex min-w-0 flex-1 [scrollbar-width:none] items-center gap-2 overflow-x-auto overscroll-x-contain [mask-image:linear-gradient(to_left,transparent,#000_24px)] py-1.5 pr-6 pl-4.5 md:m-0 md:flex-wrap md:overflow-visible md:[mask-image:none] md:p-0"
    >
      {chips.map(({ id, name, count }) => {
        const on = id === picked;
        return (
          <button
            key={id ?? "all"}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(id)}
            className={cn(
              "focus-visible:outline-ring inline-flex min-h-12 max-w-[min(280px,100vw-112px)] shrink-0 cursor-pointer items-center gap-2 rounded-3xl border-[1.5px] px-4 py-1.5 text-left text-base leading-tight transition-transform focus-visible:outline-[3px] focus-visible:outline-offset-2 active:scale-[0.97] md:max-w-full",
              on
                ? "bg-primary border-primary text-primary-foreground font-bold"
                : "bg-card border-border font-semibold",
            )}
          >
            <span className="min-w-0 wrap-anywhere">{name}</span>{" "}
            <span
              className={cn(
                "font-normal tabular-nums",
                !on && "text-muted-foreground",
              )}
            >
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );
}
