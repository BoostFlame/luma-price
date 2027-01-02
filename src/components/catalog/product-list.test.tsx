import { cleanup, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ComponentProps, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Column } from "@/lib/catalog/columns";
import type { Category, Product } from "@/lib/catalog/product";

import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

import { ProductRows } from "./product-rows";
import { ProductTable } from "./product-table";

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    prefetch,
    ...props
  }: ComponentProps<"a"> & { prefetch?: boolean; children: ReactNode }) => (
    <a href={String(href)} data-prefetch={String(prefetch)} {...props}>
      {children}
    </a>
  ),
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
}));

const CATEGORY = "c-abarrotes";
const categories: Category[] = [{ id: CATEGORY, name: "Abarrotes" }];

const shared = {
  categoryId: CATEGORY,
  updatedAt: "2026-12-12T15:00:00Z",
};
const products: Product[] = [
  {
    ...shared,
    id: "p-box",
    name: "Aceite Fino Clásico 900 ml",
    brand: "Fino",
    boxPriceCents: 26400,
    unitPriceCents: null,
    unitsPerBox: 12,
  },
  {
    ...shared,
    id: "p-unit",
    name: "Azúcar extrafina Guabirá 1 kg",
    brand: "Guabirá",
    boxPriceCents: null,
    unitPriceCents: 800,
    unitsPerBox: null,
  },
];
const [BOX_ONLY, UNIT_ONLY] = products.map(({ name }) => name);

const LOCALES = [
  {
    locale: "es",
    messages: es,
    box: "Caja",
    boxOf: "Caja × 12",
    unit: "Unidad",
    onlyBox: "Solo por caja",
    onlyUnit: "Solo por unidad",
  },
  {
    locale: "en",
    messages: en,
    box: "Box",
    boxOf: "Box × 12",
    unit: "Unit",
    onlyBox: "Box only",
    onlyUnit: "Unit only",
  },
] as const;

const USUAL: Column[] = ["brand", "box", "unit"];

function show(
  List: typeof ProductRows | typeof ProductTable,
  { locale, messages }: (typeof LOCALES)[number],
  columns: Column[],
) {
  cleanup();
  render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <List
        products={products}
        categories={categories}
        columns={columns}
        currency="BOB"
        locale={locale}
      />
    </NextIntlClientProvider>,
  );
}

const entry = (role: "listitem" | "row", name: string) => {
  const found = screen
    .getAllByRole(role)
    .find((element) => element.textContent?.includes(name));
  expect(found, name).toBeDefined();
  return found!;
};

/** The cells of a table row, in column order. */
const cells = (name: string) =>
  Array.from(entry("row", name).querySelectorAll("th, td"));

const prices = (element: HTMLElement) =>
  element.textContent?.match(/Bs/g)?.length ?? 0;

afterEach(cleanup);

describe("product list", () => {
  it("a phone row with one price shows only that price, and a table row leaves the other price cell blank without a dash", () => {
    for (const language of LOCALES) {
      show(ProductRows, language, USUAL);

      const boxRow = entry("listitem", BOX_ONLY);
      expect(boxRow).toHaveTextContent("Bs 264,00");
      expect(boxRow).toHaveTextContent(language.boxOf);
      expect(boxRow).not.toHaveTextContent(language.unit);
      expect(prices(boxRow)).toBe(1);

      const unitRow = entry("listitem", UNIT_ONLY);
      expect(unitRow).toHaveTextContent("Bs 8,00");
      expect(unitRow).toHaveTextContent(language.unit);
      expect(unitRow).not.toHaveTextContent(language.box);
      expect(prices(unitRow)).toBe(1);

      for (const row of [boxRow, unitRow]) {
        expect(row.textContent).not.toMatch(/[-–—]/);
        expect(within(row).getByRole("link")).toBeInTheDocument();
      }

      // Product, brand, box, unit.
      show(ProductTable, language, USUAL);
      const boxCells = cells(BOX_ONLY);
      expect(boxCells).toHaveLength(4);
      expect(boxCells[2]).toHaveTextContent("Bs 264,00");
      expect(boxCells[2]).toHaveTextContent(language.boxOf);
      expect(boxCells[3]?.textContent).toBe("");

      const unitCells = cells(UNIT_ONLY);
      expect(unitCells).toHaveLength(4);
      expect(unitCells[2]?.textContent).toBe("");
      expect(unitCells[3]).toHaveTextContent("Bs 8,00");
      expect(unitCells[3]).toHaveTextContent(language.unit);
    }
  });

  it("a product whose only price is hidden says Solo por caja or Solo por unidad", () => {
    for (const language of LOCALES) {
      for (const List of [ProductRows, ProductTable]) {
        const role = List === ProductRows ? "listitem" : "row";

        show(List, language, ["brand", "unit"]);
        expect(entry(role, BOX_ONLY)).toHaveTextContent(language.onlyBox);
        expect(prices(entry(role, BOX_ONLY))).toBe(0);
        expect(entry(role, UNIT_ONLY)).toHaveTextContent("Bs 8,00");
        expect(entry(role, UNIT_ONLY)).not.toHaveTextContent(language.onlyUnit);

        show(List, language, ["brand", "box"]);
        expect(entry(role, UNIT_ONLY)).toHaveTextContent(language.onlyUnit);
        expect(prices(entry(role, UNIT_ONLY))).toBe(0);
        expect(entry(role, BOX_ONLY)).toHaveTextContent("Bs 264,00");
        expect(entry(role, BOX_ONLY)).not.toHaveTextContent(language.onlyBox);
      }
    }
  });
});
