import { describe, expect, it } from "vitest";

import {
  brandKey,
  brandsOf,
  countByCategory,
  filterProducts,
  sortByName,
} from "./filter";
import type { Category, Product } from "./product";

const ABARROTES = "c-abarrotes";
const LACTEOS = "c-lacteos";
const MASCOTAS = "c-mascotas";

const categories: Category[] = [
  { id: ABARROTES, name: "Abarrotes" },
  { id: LACTEOS, name: "Lácteos" },
  { id: MASCOTAS, name: "Mascotas" },
];

let made = 0;

function product(
  name: string,
  brand: string | null = null,
  categoryId = ABARROTES,
): Product {
  made += 1;
  return {
    id: `p-${String(made).padStart(3, "0")}`,
    name,
    brand,
    categoryId,
    boxPriceCents: null,
    unitPriceCents: 800,
    unitsPerBox: null,
    updatedAt: "2026-12-12T15:00:00Z",
  };
}

const names = (list: { name: string }[]) => list.map(({ name }) => name);

describe("sortByName", () => {
  it("sorts products A to Z ignoring capitals and accents, without changing the original list", () => {
    const list = [
      product("Té con canela"),
      product("azúcar morena"),
      product("Arroz"),
      product("Ázucar impalpable"),
      product("Yogurt"),
      product("AZÚCAR extrafina"),
    ];
    const original = names(list);

    expect(names(sortByName(list))).toEqual([
      "Arroz",
      "AZÚCAR extrafina",
      "Ázucar impalpable",
      "azúcar morena",
      "Té con canela",
      "Yogurt",
    ]);
    expect(names(list)).toEqual(original);
  });
});

describe("countByCategory", () => {
  it("counts products per category, with 0 for an unused one, and only the picked brand's products when a brand is picked", () => {
    const list = [
      product("Azúcar", "Guabirá"),
      product("Papa"),
      product("Leche en polvo", "pil"),
      product("Leche fresca", "PIL", LACTEOS),
      product("Queso criollo", "San Germán", LACTEOS),
    ];

    expect(countByCategory(list, categories, null)).toEqual({
      [ABARROTES]: 3,
      [LACTEOS]: 2,
      [MASCOTAS]: 0,
    });
    expect(countByCategory(list, categories, brandKey("PIL"))).toEqual({
      [ABARROTES]: 1,
      [LACTEOS]: 1,
      [MASCOTAS]: 0,
    });
  });
});

describe("brands", () => {
  it("groups brands that differ only in capitals or accents under the most used spelling, with counts A to Z, and combines brand with category", () => {
    const list = [
      product("Yogurt bebible", "Pil", LACTEOS),
      product("Leche fresca", "PIL", LACTEOS),
      product("Mantequilla", "PIL", LACTEOS),
      product("Leche en polvo", "pil"),
      product("Huevos", "Sofia"),
      product("Jamón", "Sofía"),
      product("Cerveza", "Paceña"),
      product("Azúcar", "Guabirá"),
      product("Queso", "San Germán", LACTEOS),
      product("Papa"),
    ];
    const pil = brandKey("PIL");

    expect(brandKey("pil")).toBe(pil);
    expect(brandKey("Paceña")).toBe(brandKey("PACENA"));

    expect(brandsOf(list)).toEqual([
      { key: brandKey("Guabirá"), name: "Guabirá", count: 1 },
      { key: brandKey("Paceña"), name: "Paceña", count: 1 },
      { key: pil, name: "PIL", count: 4 },
      { key: brandKey("San Germán"), name: "San Germán", count: 1 },
      // Used as often as "Sofia": the spelling with more accents wins.
      { key: brandKey("Sofía"), name: "Sofía", count: 2 },
    ]);

    expect(
      names(filterProducts(list, { categoryId: LACTEOS, brandKey: pil })),
    ).toEqual(["Yogurt bebible", "Leche fresca", "Mantequilla"]);
    expect(
      names(filterProducts(list, { categoryId: null, brandKey: pil })),
    ).toEqual([
      "Yogurt bebible",
      "Leche fresca",
      "Mantequilla",
      "Leche en polvo",
    ]);
    expect(
      filterProducts(list, { categoryId: MASCOTAS, brandKey: pil }),
    ).toEqual([]);
    // With no brand picked, products without a brand show too.
    expect(
      filterProducts(list, { categoryId: null, brandKey: null }),
    ).toHaveLength(list.length);
  });
});
