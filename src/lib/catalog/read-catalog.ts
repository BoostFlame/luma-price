import "server-only";

import { z } from "zod";

import { CURRENCIES } from "@/lib/money/format-price";
import { createClient } from "@/lib/supabase/server";

import { sortByName } from "./filter";
import type { Catalog } from "./product";

const currency = z.enum(CURRENCIES);

/** Only the code is logged: a database message can hold data. */
function failed(code?: string): never {
  console.error("catalog: read failed", code);
  throw new Error("catalog: read failed");
}

/** Everything the home page lists. RLS lets only an active account read it. */
export async function readCatalog(): Promise<Catalog> {
  const supabase = await createClient();
  const [categories, products, settings] = await Promise.all([
    supabase.from("categories").select("id, name"),
    supabase
      .from("products")
      .select(
        "id, name, brand, category_id, box_price_cents, unit_price_cents, units_per_box, updated_at",
      ),
    supabase.from("store_settings").select("currency").single(),
  ]);
  if (categories.error) failed(categories.error.code);
  if (products.error) failed(products.error.code);
  if (settings.error) failed(settings.error.code);
  const parsed = currency.safeParse(settings.data.currency);
  if (!parsed.success) failed("unknown currency");

  return {
    currency: parsed.data,
    categories: sortByName(categories.data),
    products: sortByName(
      products.data.map((row) => ({
        id: row.id,
        name: row.name,
        brand: row.brand,
        categoryId: row.category_id,
        boxPriceCents: row.box_price_cents,
        unitPriceCents: row.unit_price_cents,
        unitsPerBox: row.units_per_box,
        updatedAt: row.updated_at,
      })),
    ),
  };
}

/** A product's name, or null for an address that names no product. */
export async function readProductName(id: string): Promise<string | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("products")
    .select("name")
    .eq("id", id)
    .maybeSingle();
  if (error) failed(error.code);
  return data?.name ?? null;
}
