"use client";

import { useTranslations } from "next-intl";
import { useCallback, useRef, useState } from "react";

import {
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  SearchIcon,
  TagIcon,
} from "@/components/icons";
import { Panel } from "@/components/ui/panel";
import type { Brand } from "@/lib/catalog/filter";
import { normalizeText } from "@/lib/search-text";
import { cn } from "@/lib/utils";

type Props = {
  /** The picked brand, as the whole catalog spells it. */
  brand: Brand | null;
  /** The brands to choose from: those of the picked category. */
  brands: Brand[];
  /** Products in the picked category, with or without a brand. */
  total: number;
  categoryName: string | null;
  onPick: (brandKey: string | null) => void;
};

type ListProps = Omit<Props, "onPick"> & {
  onPick: (brandKey: string | null) => void;
};

/** What the open panel holds. It mounts on opening, so typing starts empty. */
function BrandList({ brand, brands, total, categoryName, onPick }: ListProps) {
  const t = useTranslations("Catalog");
  const [typed, setTyped] = useState("");
  const wanted = normalizeText(typed);
  const found = brands.filter(({ key }) => key.includes(wanted));
  const note = !brands.length
    ? t("noBrands")
    : found.length
      ? null
      : t("noBrand", { text: typed.trim() });

  // The height it opens with stays while typing, so nothing jumps.
  const keepHeight = useCallback((box: HTMLDivElement | null) => {
    if (box) box.style.minHeight = `${box.offsetHeight}px`;
  }, []);

  const items = [
    ...(wanted ? [] : [{ key: null, name: t("all"), count: total }]),
    ...found,
  ];

  return (
    <div ref={keepHeight} className="flex flex-col content-start gap-2">
      {categoryName && (
        <p className="text-muted-foreground text-[15px] wrap-anywhere">
          {t("brandsIn", { category: categoryName })}
        </p>
      )}
      <div className="relative shrink-0">
        <span className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2">
          <SearchIcon size={22} />
        </span>
        <input
          type="search"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          autoComplete="off"
          enterKeyHint="done"
          aria-label={t("findBrand")}
          placeholder={t("findBrand")}
          className="border-input bg-card placeholder:text-muted-foreground focus-visible:outline-ring h-13 w-full appearance-none rounded-lg border-[1.5px] pr-3.5 pl-11.5 text-base focus-visible:outline-[3px] [&::-webkit-search-cancel-button]:hidden"
        />
      </div>
      <ul className="divide-border -mx-2 max-h-[calc(85dvh-220px)] overflow-y-auto overscroll-contain md:max-h-75">
        {items.map(({ key, name, count }) => {
          const on = key === (brand?.key ?? null);
          return (
            <li
              key={key ?? "all"}
              className="border-border border-b last:border-0"
            >
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onPick(key)}
                className={cn(
                  "hover:bg-accent hover:text-accent-foreground focus-visible:outline-ring grid min-h-13 w-full cursor-pointer grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-sm p-2 text-left text-base leading-tight font-semibold focus-visible:outline-[3px] focus-visible:-outline-offset-3",
                  on && "bg-accent text-accent-foreground",
                )}
              >
                <span>{on && <CheckIcon size={22} />}</span>
                <span className="wrap-anywhere">{name}</span>{" "}
                <span className="font-normal tabular-nums">{count}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {note && (
        <p
          role="status"
          className="text-muted-foreground px-2 py-5 text-center wrap-anywhere"
        >
          {note}
        </p>
      )}
    </div>
  );
}

/** The Brand button on its own line, with the list it opens. */
export function BrandFilter({ onPick, ...props }: Props) {
  const t = useTranslations("Catalog");
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { brand } = props;

  function pick(key: string | null) {
    setOpen(false);
    onPick(key);
  }

  function clear() {
    // The clear button goes away: the focus moves to the brand button.
    box.current?.querySelector("button")?.focus();
    onPick(null);
  }

  return (
    <div
      ref={box}
      className={cn(
        "flex max-w-[min(100%,480px)] justify-self-start rounded-lg border-[1.5px] text-base leading-tight",
        brand
          ? "bg-primary border-primary text-primary-foreground font-bold"
          : "bg-card border-border font-semibold",
        open && !brand && "bg-accent border-primary text-accent-foreground",
      )}
    >
      <Panel
        open={open}
        onOpenChange={setOpen}
        title={t("brand")}
        hideTitle
        trigger={
          <button
            type="button"
            className="focus-visible:outline-ring flex min-h-12 min-w-12 cursor-pointer items-center gap-2 rounded-[14px] py-1.5 pr-3 pl-3.5 text-left focus-visible:outline-[3px] focus-visible:outline-offset-2"
          >
            <span className="shrink-0">
              <TagIcon size={20} />
            </span>
            <span className="line-clamp-2 min-w-0 wrap-anywhere">
              {brand ? `${t("brand")}: ${brand.name}` : t("brand")}
            </span>
            {!brand && <ChevronDownIcon size={20} />}
          </button>
        }
      >
        <BrandList {...props} onPick={pick} />
      </Panel>
      {brand && (
        <button
          type="button"
          onClick={clear}
          aria-label={t("clearBrand", { brand: brand.name })}
          className="focus-visible:outline-ring relative grid min-h-12 min-w-12 shrink-0 cursor-pointer place-items-center rounded-[14px] before:absolute before:inset-y-3 before:left-0 before:w-[1.5px] before:bg-current before:opacity-50 focus-visible:outline-[3px] focus-visible:outline-offset-2"
        >
          <CloseIcon size={20} />
        </button>
      )}
    </div>
  );
}
