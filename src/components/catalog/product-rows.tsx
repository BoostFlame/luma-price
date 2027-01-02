import { useTranslations } from "next-intl";

import type { Locale } from "@/i18n/routing";
import type { Column } from "@/lib/catalog/columns";
import type { Category, Product } from "@/lib/catalog/product";
import { formatUpdated } from "@/lib/catalog/updated-date";
import type { Currency } from "@/lib/money/format-price";

import { ProductLink } from "./product-link";
import { ProductPrice } from "./product-price";

export type ListProps = {
  products: Product[];
  categories: Category[];
  columns: Column[];
  currency: Currency;
  locale: Locale;
};

const FACT = "text-muted-foreground mt-0.5 block text-[15px]";

/** The list on a phone: one card for each product. */
export function ProductRows({
  products,
  categories,
  columns,
  currency,
  locale,
}: ListProps) {
  const t = useTranslations("Catalog");
  const categoryNames = new Map(categories.map(({ id, name }) => [id, name]));

  return (
    <ul className="grid grid-cols-[minmax(0,1fr)] gap-3">
      {products.map((product) => {
        const facts = [
          columns.includes("brand") && product.brand,
          columns.includes("category") && categoryNames.get(product.categoryId),
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <li key={product.id} data-testid="product">
            <ProductLink
              id={product.id}
              className="glass glass-still focus-visible:outline-ring flex min-h-21 items-center gap-3.5 rounded-2xl px-4.5 py-3.5 transition-transform focus-visible:outline-[3px] focus-visible:outline-offset-2 active:scale-[0.985]"
            >
              <span className="min-w-0 flex-1 wrap-anywhere">
                <span
                  data-testid="product-name"
                  className="block font-bold text-balance"
                >
                  {product.name}
                </span>
                {facts && <span className={FACT}>{facts}</span>}
                {columns.includes("updated") && (
                  <span className={FACT}>
                    {t("updatedOn", {
                      date: formatUpdated(product.updatedAt, locale),
                    })}
                  </span>
                )}
              </span>
              <span className="grid shrink-0 gap-2 text-right">
                {(["box", "unit"] as const)
                  .filter((column) => columns.includes(column))
                  .map((column) => (
                    <ProductPrice
                      key={column}
                      product={product}
                      column={column}
                      columns={columns}
                      currency={currency}
                    />
                  ))}
              </span>
            </ProductLink>
          </li>
        );
      })}
    </ul>
  );
}
