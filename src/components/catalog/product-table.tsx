import { useTranslations } from "next-intl";
import type { MouseEvent } from "react";

import type { Column } from "@/lib/catalog/columns";
import { formatUpdated } from "@/lib/catalog/updated-date";
import { cn } from "@/lib/utils";

import { ProductLink } from "./product-link";
import { ProductPrice } from "./product-price";
import type { ListProps } from "./product-rows";

// Each column's share of the table's width, from the approved design.
const NAME_SHARE = 42;
const SHARES: Record<Column, number> = {
  brand: 26,
  category: 22,
  updated: 16,
  box: 16,
  unit: 16,
};

const CELL =
  "px-2 py-2.5 align-middle first:pl-5.5 last:pr-5.5 lg:px-3 break-words";

/** The whole row opens the product, through its one link. */
function openRow(event: MouseEvent<HTMLTableRowElement>) {
  if ((event.target as Element).closest("a")) return;
  event.currentTarget.querySelector("a")?.click();
}

/** The list from 768 px up: one table. */
export function ProductTable({
  products,
  categories,
  columns,
  currency,
  locale,
}: ListProps) {
  const t = useTranslations("Catalog");
  const categoryNames = new Map(categories.map(({ id, name }) => [id, name]));
  const total = columns.reduce(
    (sum, column) => sum + SHARES[column],
    NAME_SHARE,
  );
  const width = (share: number) => ({ width: `${(100 * share) / total}%` });
  const isPrice = (column: Column) => column === "box" || column === "unit";

  return (
    <div className="glass glass-still overflow-hidden rounded-2xl">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="bg-muted text-muted-foreground h-12 text-sm">
            <th
              scope="col"
              className={cn(CELL, "font-semibold")}
              style={width(NAME_SHARE)}
            >
              {t("product")}
            </th>
            {columns.map((column) => (
              <th
                key={column}
                scope="col"
                className={cn(
                  CELL,
                  "font-semibold",
                  isPrice(column) && "text-right",
                )}
                style={width(SHARES[column])}
              >
                {t(column)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {products.map((product) => (
            <tr
              key={product.id}
              data-testid="product"
              onClick={openRow}
              className="border-border hover:bg-accent focus-within:outline-ring h-17 cursor-pointer border-t transition-colors focus-within:outline-[3px] focus-within:-outline-offset-3"
            >
              <td className={CELL}>
                <ProductLink
                  id={product.id}
                  data-testid="product-name"
                  className="font-bold wrap-anywhere outline-none"
                >
                  {product.name}
                </ProductLink>
              </td>
              {columns.map((column) =>
                column === "box" || column === "unit" ? (
                  <td key={column} className={cn(CELL, "text-right")}>
                    <ProductPrice
                      product={product}
                      column={column}
                      columns={columns}
                      currency={currency}
                    />
                  </td>
                ) : (
                  <td
                    key={column}
                    className={cn(
                      CELL,
                      "text-muted-foreground text-[15px]",
                      column === "updated" && "whitespace-nowrap",
                    )}
                  >
                    {column === "brand" && product.brand}
                    {column === "category" &&
                      categoryNames.get(product.categoryId)}
                    {column === "updated" &&
                      formatUpdated(product.updatedAt, locale)}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
