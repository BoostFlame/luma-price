"use client";

import { useLocale } from "next-intl";
import type { ComponentProps, MouseEvent } from "react";

import { Link } from "@/i18n/navigation";
import { leaveForProduct } from "@/lib/catalog/list-view";

type Props = Omit<ComponentProps<"a">, "href" | "onClick"> & { id: string };

/** Opens a product, remembering the place in the list to come back to. */
export function ProductLink({ id, ...props }: Props) {
  const locale = useLocale();

  function remember(event: MouseEvent) {
    // A tap for a new tab leaves this list where it is.
    const { button, metaKey, ctrlKey, shiftKey, altKey } = event;
    if (button !== 0 || metaKey || ctrlKey || shiftKey || altKey) return;
    leaveForProduct(window.scrollY, locale);
  }

  return (
    // Not loaded ahead: a list of 500 would ask for 500 pages.
    <Link
      href={`/products/${id}`}
      prefetch={false}
      onClick={remember}
      {...props}
    />
  );
}
