import { normalizeText } from "@/lib/search-text";

import type { Category, Product } from "./product";

export type Filters = { categoryId: string | null; brandKey: string | null };

export type Brand = { key: string; name: string; count: number };

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** A to Z ignoring capitals and accents; the id settles a tie. A new list. */
export function sortByName<T extends { id: string; name: string }>(
  list: readonly T[],
): T[] {
  return list
    .map((item) => ({ item, key: normalizeText(item.name) }))
    .sort((a, b) => compare(a.key, b.key) || compare(a.item.id, b.item.id))
    .map(({ item }) => item);
}

/** What two spellings of one brand share. */
export const brandKey = (brand: string): string => normalizeText(brand);

const keyOf = ({ brand }: Product) => (brand ? brandKey(brand) : "");

// An accented letter is two characters once decomposed.
const accents = (name: string) => name.normalize("NFD").length;

/**
 * Each brand once, A to Z, under the spelling used most. Used equally, the one
 * with more accents wins.
 */
export function brandsOf(products: readonly Product[]): Brand[] {
  const spellings = new Map<string, Map<string, number>>();
  for (const product of products) {
    const key = keyOf(product);
    if (!key) continue;
    const names = spellings.get(key) ?? new Map<string, number>();
    const name = product.brand!.trim();
    names.set(name, (names.get(name) ?? 0) + 1);
    spellings.set(key, names);
  }
  return [...spellings]
    .map(([key, names]) => {
      const [[name]] = [...names].sort(
        ([a, used], [b, other]) => other - used || accents(b) - accents(a),
      );
      const count = [...names.values()].reduce((sum, used) => sum + used, 0);
      return { key, name, count };
    })
    .sort((a, b) => compare(a.key, b.key));
}

export function filterProducts(
  products: readonly Product[],
  { categoryId, brandKey }: Filters,
): Product[] {
  return products.filter(
    (product) =>
      (categoryId === null || product.categoryId === categoryId) &&
      (brandKey === null || keyOf(product) === brandKey),
  );
}

/** Products per category, of the picked brand only when there is one. */
export function countByCategory(
  products: readonly Product[],
  categories: readonly Category[],
  brandKey: string | null,
): Record<string, number> {
  const counts = Object.fromEntries(categories.map(({ id }) => [id, 0]));
  for (const product of filterProducts(products, {
    categoryId: null,
    brandKey,
  })) {
    if (product.categoryId in counts) counts[product.categoryId] += 1;
  }
  return counts;
}
