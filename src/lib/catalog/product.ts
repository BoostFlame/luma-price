import type { Currency } from "@/lib/money/format-price";

export type Product = {
  id: string;
  name: string;
  brand: string | null;
  categoryId: string;
  boxPriceCents: number | null;
  unitPriceCents: number | null;
  unitsPerBox: number | null;
  updatedAt: string;
};

export type Category = { id: string; name: string };

export type Catalog = {
  products: Product[];
  categories: Category[];
  currency: Currency;
};
