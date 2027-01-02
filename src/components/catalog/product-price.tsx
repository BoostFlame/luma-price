import { useTranslations } from "next-intl";

import type { Column } from "@/lib/catalog/columns";
import type { Product } from "@/lib/catalog/product";
import { formatPrice, type Currency } from "@/lib/money/format-price";

type Props = {
  product: Product;
  column: "box" | "unit";
  columns: readonly Column[];
  currency: Currency;
};

const CAPTION = "text-muted-foreground block text-[13px] font-semibold";

/**
 * One price with its caption. When the product's only price is the hidden one, a
 * short note says so: it never looks as if it had no price.
 */
export function ProductPrice({ product, column, columns, currency }: Props) {
  const t = useTranslations("Catalog");
  const cents =
    column === "box" ? product.boxPriceCents : product.unitPriceCents;

  if (cents === null) {
    const other = column === "box" ? "unit" : "box";
    if (columns.includes(other)) return null;
    return (
      <span className={CAPTION}>
        {t(other === "box" ? "onlyBox" : "onlyUnit")}
      </span>
    );
  }

  const caption =
    column === "unit"
      ? t("unit")
      : product.unitsPerBox
        ? t("boxOf", { units: String(product.unitsPerBox) })
        : t("box");
  return (
    <span className="block whitespace-nowrap">
      <span className="block text-xl leading-tight font-extrabold tabular-nums">
        {formatPrice(cents, currency)}
      </span>
      <span className={CAPTION}>{caption}</span>
    </span>
  );
}
