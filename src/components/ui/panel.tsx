"use client";

import { Popover, Slot } from "radix-ui";
import { useLayoutEffect, useRef, type ReactNode } from "react";

import { useWide } from "@/lib/use-wide";
import { cn } from "@/lib/utils";

import { BottomSheet } from "./bottom-sheet";

type Props = {
  open: boolean;
  /** A stable function, such as a state setter. */
  onOpenChange: (open: boolean) => void;
  title: string;
  /** A single button. */
  trigger: ReactNode;
  align?: "start" | "end";
  /** The dropdown shows no title; its name is still read out. */
  hideTitle?: boolean;
  className?: string;
  children: ReactNode;
};

/** A bottom sheet on phones, a dropdown under its button from 768 px. */
export function Panel({
  open,
  onOpenChange,
  title,
  trigger,
  align = "start",
  hideTitle = false,
  className,
  children,
}: Props) {
  const wide = useWide();
  const button = useRef<HTMLButtonElement>(null);

  // Closed when the screen changes size class, or when Next.js hides the page
  // it leaves and keeps its state.
  useLayoutEffect(() => () => onOpenChange(false), [wide, onOpenChange]);

  if (!wide) {
    return (
      <>
        <Slot.Root
          ref={button}
          onClick={() => onOpenChange(true)}
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          {trigger}
        </Slot.Root>
        <BottomSheet
          open={open}
          onClose={() => onOpenChange(false)}
          title={title}
          returnFocus={() => button.current}
          className={cn("glass-panel", className)}
        >
          {children}
        </BottomSheet>
      </>
    );
  }

  return (
    // Modal: a tap outside only closes it.
    <Popover.Root modal open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={title}
          align={align}
          sideOffset={8}
          collisionPadding={8}
          className={cn(
            "glass glass-panel animate-menu-drop z-50 max-h-(--radix-popover-content-available-height) w-85 overflow-y-auto rounded-2xl px-4.5 py-4",
            className,
          )}
        >
          {!hideTitle && (
            <h2 className="text-[length:var(--text-size-title)] leading-tight font-bold">
              {title}
            </h2>
          )}
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
