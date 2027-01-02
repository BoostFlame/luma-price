// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readCatalog } from "./read-catalog";

type Reply = {
  data: Record<string, unknown>[] | null;
  error: { code: string; message: string } | null;
};

const replies = new Map<string, Reply>();

/** A query that takes any chain of calls and answers with the table's reply. */
function query(table: string) {
  let one = false;
  const builder: object = new Proxy(
    {},
    {
      get(_, method) {
        if (method === "then") {
          const { data, error } = replies.get(table)!;
          return (done: (value: unknown) => unknown) =>
            done({ data: one && data ? data[0] : data, error });
        }
        return () => {
          if (method === "single" || method === "maybeSingle") one = true;
          return builder;
        };
      },
    },
  );
  return builder;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: (table: string) => query(table) }),
}));

const CATEGORY = "3f1c1f0e-2222-4a5b-8c9d-000000000001";
const OTHER_CATEGORY = "3f1c1f0e-2222-4a5b-8c9d-000000000002";

const row = (id: string, name: string, more: Record<string, unknown>) => ({
  id,
  name,
  brand: null,
  category_id: CATEGORY,
  box_price_cents: null,
  unit_price_cents: null,
  units_per_box: null,
  updated_at: "2026-12-12T15:00:00+00:00",
  ...more,
});

function fillReplies() {
  replies.set("categories", {
    data: [
      { id: OTHER_CATEGORY, name: "Lácteos" },
      { id: CATEGORY, name: "Abarrotes" },
    ],
    error: null,
  });
  replies.set("products", {
    data: [
      row("p-2", "Azúcar extrafina", {
        brand: "Guabirá",
        unit_price_cents: 800,
      }),
      row("p-1", "Aceite Fino", {
        brand: "Fino",
        box_price_cents: 26400,
        units_per_box: 12,
      }),
    ],
    error: null,
  });
  replies.set("store_settings", { data: [{ currency: "BOB" }], error: null });
}

beforeEach(() => {
  replies.clear();
  fillReplies();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("readCatalog", () => {
  it("readCatalog returns products, categories and the currency, and throws a plain error when any of the three reads fails", async () => {
    await expect(readCatalog()).resolves.toEqual({
      currency: "BOB",
      categories: [
        { id: CATEGORY, name: "Abarrotes" },
        { id: OTHER_CATEGORY, name: "Lácteos" },
      ],
      products: [
        {
          id: "p-1",
          name: "Aceite Fino",
          brand: "Fino",
          categoryId: CATEGORY,
          boxPriceCents: 26400,
          unitPriceCents: null,
          unitsPerBox: 12,
          updatedAt: "2026-12-12T15:00:00+00:00",
        },
        {
          id: "p-2",
          name: "Azúcar extrafina",
          brand: "Guabirá",
          categoryId: CATEGORY,
          boxPriceCents: null,
          unitPriceCents: 800,
          unitsPerBox: null,
          updatedAt: "2026-12-12T15:00:00+00:00",
        },
      ],
    });

    for (const table of ["categories", "products", "store_settings"]) {
      fillReplies();
      replies.set(table, {
        data: null,
        error: { code: "42501", message: "private database detail" },
      });
      vi.mocked(console.error).mockClear();

      await expect(readCatalog(), table).rejects.toThrow(
        /^catalog: read failed$/,
      );
      const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
      expect(logged, table).toContain("42501");
      expect(logged, table).not.toContain("private database detail");
    }
  });
});
