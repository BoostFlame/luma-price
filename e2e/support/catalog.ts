import { randomUUID } from "node:crypto";

import { admin } from "./accounts";

// Catalog data for the browser tests, made with the service-role key against a
// LOCAL database only. Each test adds its own category and brand, and removes
// them; the sample products are never changed.

export type NewProduct = {
  name: string;
  brand?: string | null;
  boxPriceCents?: number | null;
  unitPriceCents?: number | null;
  unitsPerBox?: number | null;
};

/** A short text no other test uses. */
export const unique = () => randomUUID().slice(0, 8);

export async function addCategory(name: string) {
  const { data, error } = await admin()
    .from("categories")
    .insert({ name })
    .select("id, name")
    .single();
  if (error) throw error;
  return data;
}

export async function addProducts(categoryId: string, products: NewProduct[]) {
  const { error } = await admin()
    .from("products")
    .insert(
      products.map((product) => ({
        name: product.name,
        brand: product.brand ?? null,
        category_id: categoryId,
        box_price_cents: product.boxPriceCents ?? null,
        unit_price_cents: product.unitPriceCents ?? null,
        units_per_box: product.unitsPerBox ?? null,
      })),
    );
  if (error) throw error;
}

export async function removeCategory(id: string) {
  const service = admin();
  const products = await service
    .from("products")
    .delete()
    .eq("category_id", id);
  if (products.error) throw products.error;
  const category = await service.from("categories").delete().eq("id", id);
  if (category.error) throw category.error;
}

// The 500 product catalog: the 25 sample products and 475 more. Fixed ids, so
// two runs share it; auth.teardown.ts removes it.
const FILL_CATEGORY_ID = "eeeeeeee-0000-4000-8000-000000000500";
const FILL_COUNT = 475;

const fillName = (index: number) =>
  `ZZZ carga ${String(index).padStart(3, "0")}`;

/** The name that sorts last once the catalog is filled. */
export const LAST_FILL_NAME = fillName(FILL_COUNT);

export async function fillTo500() {
  const service = admin();
  const category = await service
    .from("categories")
    .insert({ id: FILL_CATEGORY_ID, name: "E2E 500 productos" });
  // 23505: the other screen size's run added it already.
  if (category.error && category.error.code !== "23505") throw category.error;
  const { error } = await service.from("products").upsert(
    Array.from({ length: FILL_COUNT }, (_, i) => ({
      id: `eeeeeeee-0000-4000-9000-${String(i + 1).padStart(12, "0")}`,
      name: fillName(i + 1),
      brand: `Carga ${i % 20}`,
      category_id: FILL_CATEGORY_ID,
      box_price_cents: 12000,
      unit_price_cents: 1100,
      units_per_box: 12,
    })),
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (error) throw error;
}

export async function removeFill() {
  await removeCategory(FILL_CATEGORY_ID);
}
