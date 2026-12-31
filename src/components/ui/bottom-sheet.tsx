"use client";

import { useTranslations } from "next-intl";
import { Dialog } from "radix-ui";
import { useEffect, useRef, type ReactNode } from "react";

import { CloseIcon } from "@/components/icons";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  /** While saving, the sheet can't be closed. */
  busy?: boolean;
  /** Where focus goes after closing: there's no trigger to return to. */
  returnFocus?: () => HTMLElement | null;
  className?: string;
  children: ReactNode;
};

/** A sheet from the bottom of the screen, over a scrim. */
export function BottomSheet({
  open,
  onClose,
  title,
  busy = false,
  returnFocus,
  className,
  children,
}: Props) {
  const t = useTranslations("Shell");
  const heading = useRef<HTMLHeadingElement>(null);

  // A new title means new content: start again from the top.
  useEffect(() => {
    heading.current?.focus();
  }, [title]);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="bg-scrim fixed inset-0 z-40" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            heading.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnFocus?.()?.focus();
          }}
          className={cn(
            "glass animate-sheet-up md:form-width fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-3xl px-4.5 pt-2.5 pb-[calc(22px+env(safe-area-inset-bottom))] md:px-6",
            className,
          )}
        >
          <div
            aria-hidden="true"
            className="bg-input mx-auto mb-1.5 h-[5px] w-10 rounded-full"
          />
          <div className="mb-2 flex items-center justify-between gap-2">
            <Dialog.Title
              ref={heading}
              tabIndex={-1}
              className="text-[length:var(--text-size-title)] leading-tight font-bold outline-none"
            >
              {title}
            </Dialog.Title>
            <Dialog.Close
              aria-label={t("close")}
              className="focus-visible:outline-ring -mr-2 grid size-12 shrink-0 cursor-pointer place-items-center rounded-full focus-visible:outline-[3px]"
            >
              <CloseIcon />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
