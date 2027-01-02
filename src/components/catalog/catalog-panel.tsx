"use client";

import { useTranslations } from "next-intl";
import { useLayoutEffect, useRef, useState } from "react";

import { BoxIcon } from "@/components/icons";
import { MessageCard } from "@/components/shell/message-card";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/routing";
import {
  brandsOf,
  countByCategory,
  filterProducts,
  type Filters,
} from "@/lib/catalog/filter";
import {
  clearReturn,
  readReturnScroll,
  setFilters,
} from "@/lib/catalog/list-view";
import type { Catalog } from "@/lib/catalog/product";
import { useColumns, useListView } from "@/lib/catalog/use-catalog-view";
import type { Role } from "@/lib/roles";
import { useWide } from "@/lib/use-wide";

import { BrandFilter } from "./brand-filter";
import { CategoryChips } from "./category-chips";
import { ColumnsButton } from "./columns-button";
import { TableSkeleton } from "./catalog-skeleton";
import { ProductRows, type ListProps } from "./product-rows";
import { ProductTable } from "./product-table";

type Props = { catalog: Catalog; role: Role; locale: Locale };

/** Puts the list back where it was when a product was opened from it. */
function useReturnScroll() {
  useLayoutEffect(() => {
    const top = readReturnScroll();
    if (top === null) return;
    window.scrollTo(0, top);
    // Once more: Next.js may move the page after the list appears.
    const frame = requestAnimationFrame(() => {
      window.scrollTo(0, top);
      clearReturn();
    });
    return () => cancelAnimationFrame(frame);
  }, []);
}

/** Rows on a phone, a table from 768 px; only one once the page is running. */
function ProductList(props: ListProps) {
  // Null on the server and during hydration, which don't know the width.
  const wide = useWide();
  return (
    <>
      {/* The rows stay the same elements once the page runs, so 500 aren't
          rebuilt, and CSS hides them as soon as the screen gets wider. */}
      {wide !== true && (
        <div className="md:hidden">
          <ProductRows {...props} />
        </div>
      )}
      {wide === null && (
        <div className="hidden md:block">
          <TableSkeleton />
        </div>
      )}
      {wide === true && <ProductTable {...props} />}
    </>
  );
}

/** The price list with its filters. */
export function CatalogPanel({ catalog, role, locale }: Props) {
  const t = useTranslations("Catalog");
  const { products, categories, currency } = catalog;
  const view = useListView();
  const columns = useColumns();
  const [announcement, setAnnouncement] = useState("");
  const filtersBox = useRef<HTMLDivElement>(null);
  useReturnScroll();

  if (!products.length) {
    return (
      <MessageCard
        titleAs="h2"
        icon={<BoxIcon size={30} />}
        title={t("noneTitle")}
      >
        {t(role === "admin" ? "noneAdmin" : "noneHelper")}
      </MessageCard>
    );
  }

  // A category or brand that is gone from the catalog is ignored.
  const category = categories.find(({ id }) => id === view.categoryId);
  const allBrands = brandsOf(products);
  const brand = allBrands.find(({ key }) => key === view.brandKey) ?? null;
  const filters: Filters = {
    categoryId: category?.id ?? null,
    brandKey: brand?.key ?? null,
  };
  const shown = filterProducts(products, filters);
  const inCategory = filterProducts(products, { ...filters, brandKey: null });
  // The spelling comes from the whole catalog, so every category shows the same.
  const names = new Map(allBrands.map(({ key, name }) => [key, name]));
  const brands = brandsOf(inCategory).map((item) => ({
    ...item,
    name: names.get(item.key) ?? item.name,
  }));

  function pick(next: Partial<Filters>) {
    const picked = { ...filters, ...next };
    setFilters(picked);
    setAnnouncement(
      t("count", { count: filterProducts(products, picked).length }),
    );
  }

  function showAll() {
    // This button goes away with its message: the focus moves to "All".
    filtersBox.current
      ?.querySelector<HTMLButtonElement>("[role=group] button")
      ?.focus({ preventScroll: true });
    pick({ categoryId: null, brandKey: null });
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div ref={filtersBox} className="grid grid-cols-[minmax(0,1fr)] gap-3">
        <div className="flex items-center gap-1 md:items-start md:gap-4">
          <CategoryChips
            categories={categories}
            counts={countByCategory(products, categories, filters.brandKey)}
            total={
              filterProducts(products, { ...filters, categoryId: null }).length
            }
            picked={filters.categoryId}
            onPick={(categoryId) => pick({ categoryId })}
          />
          <ColumnsButton columns={columns} />
        </div>
        <BrandFilter
          brand={brand}
          brands={brands}
          total={inCategory.length}
          categoryName={category?.name ?? null}
          onPick={(brandKey) => pick({ brandKey })}
        />
      </div>

      {shown.length ? (
        <ProductList
          products={shown}
          categories={categories}
          columns={columns}
          currency={currency}
          locale={locale}
        />
      ) : (
        <MessageCard
          titleAs="h2"
          icon={<BoxIcon size={30} />}
          title={
            brand
              ? t("bothTitle", {
                  brand: brand.name,
                  category: category?.name ?? "",
                })
              : t("emptyTitle")
          }
          action={
            <Button type="button" onClick={showAll}>
              {t(brand ? "clear" : "all")}
            </Button>
          }
        >
          {t(brand ? "both" : "empty")}
        </MessageCard>
      )}

      <p role="status" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
