// @vitest-environment node
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createAdminClient } from "./admin";

// Database test: runs only when SUPABASE_DB_TESTS=1 (see connection.db.test.ts).
// Covers the products and categories migration, its access rules, the sample
// data and the written rollback (spec 002, US-1).
const runDbTests = process.env.SUPABASE_DB_TESTS === "1";

const MIGRATION = "20270101120000_products_and_categories.sql";
const PERMISSION_DENIED = "42501";
const NOT_NULL = "23502";
const FOREIGN_KEY = "23503";
const UNIQUE = "23505";
const CHECK = "23514";
const NOT_A_WHOLE_NUMBER = "22P02";
const PASSWORD = `Db-test-${randomUUID()}`;
const FIRST_SAMPLE_ID = "aaaaaaaa-0000-4000-8000-000000000001";

const root = path.resolve(__dirname, "../../..");
const readSql = (file: string) =>
  readFileSync(path.join(root, "supabase", file), "utf8");

type Category = { id: string; name: string; updated_at: string };
type Product = {
  id: string;
  name: string;
  brand: string | null;
  category_id: string;
  box_price_cents: number | null;
  unit_price_cents: number | null;
  units_per_box: number | null;
  updated_at: string;
};

/** A client of its own for each person, so their sessions don't mix. */
function anonClient(): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

function psql(sql: string): string[] {
  return execFileSync(
    "docker",
    [
      ...["exec", "-i", "supabase_db_luma-price"],
      ...["psql", "-U", "postgres", "-d", "postgres", "-qAt"],
      ...["-v", "ON_ERROR_STOP=1"],
    ],
    { input: sql, encoding: "utf8" },
  )
    .trim()
    .split("\n");
}

const categoryName = () => `Prueba ${randomUUID()}`;

describe.skipIf(!runDbTests)("products and categories", () => {
  const accountIds: string[] = [];
  const categoryIds: string[] = [];
  let service: SupabaseClient;
  let admin: SupabaseClient;
  let helper: SupabaseClient;
  let goneHelper: SupabaseClient;
  let goneAdmin: SupabaseClient;

  /** A signed-in person. Deactivating happens after they signed in. */
  async function createPerson(role: "admin" | "helper", active = true) {
    const email = `db-test-${randomUUID()}@example.com`;
    const { data, error } = await service.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
    });
    if (error) throw error;
    accountIds.push(data.user.id);

    const client = anonClient();
    const signIn = await client.auth.signInWithPassword({
      email,
      password: PASSWORD,
    });
    if (signIn.error) throw signIn.error;

    const profile = await service
      .from("profiles")
      .update({ role, active })
      .eq("id", data.user.id);
    if (profile.error) throw profile.error;
    return client;
  }

  /** Remembers a category so that it, and its products, are removed at the end. */
  function track(rows: { id: string }[] | { id: string } | null) {
    for (const row of [rows ?? []].flat()) categoryIds.push(row.id);
  }

  async function addCategory(name = categoryName()): Promise<Category> {
    const { data, error } = await service
      .from("categories")
      .insert({ name })
      .select()
      .single();
    expect(error).toBeNull();
    track(data);
    return data as Category;
  }

  async function addProduct(
    categoryId: string,
    fields: Partial<Product> = {},
  ): Promise<Product> {
    const { data, error } = await service
      .from("products")
      .insert({
        name: "Producto de prueba",
        category_id: categoryId,
        unit_price_cents: 950,
        ...fields,
      })
      .select()
      .single();
    expect(error).toBeNull();
    return data as Product;
  }

  /** What the database answers when an Admin adds this product. */
  async function addAsAdmin(fields: Record<string, unknown>) {
    const { error } = await admin.from("products").insert(fields);
    return error?.code ?? null;
  }

  async function readRow<Row>(table: string, id: string): Promise<Row | null> {
    const { data, error } = await service
      .from(table)
      .select()
      .eq("id", id)
      .maybeSingle();
    expect(error).toBeNull();
    return data as Row | null;
  }

  beforeAll(async () => {
    service = createAdminClient() as unknown as SupabaseClient;
    admin = await createPerson("admin");
    helper = await createPerson("helper");
    goneHelper = await createPerson("helper", false);
    goneAdmin = await createPerson("admin", false);
  });

  afterAll(async () => {
    await service.from("products").delete().in("category_id", categoryIds);
    await service.from("categories").delete().in("id", categoryIds);
    await Promise.all(
      accountIds.map((id) => service.auth.admin.deleteUser(id)),
    );
  });

  describe("products (AC-1.1 to AC-1.4)", () => {
    it("a product keeps its name, brand, category, prices, units per box and last-updated date, and brand, one price and units may be empty", async () => {
      const category = await addCategory();
      const full = {
        name: "Leche fresca natural PIL 946 ml",
        brand: "PIL",
        category_id: category.id,
        box_price_cents: 8400,
        unit_price_cents: 750,
        units_per_box: 12,
      };

      const saved = await addProduct(category.id, full);

      const found = await readRow<Product>("products", saved.id);
      expect(found).toMatchObject(full);
      expect(Date.parse(found?.updated_at ?? "")).not.toBeNaN();

      const unitOnly = await addAsAdmin({
        name: "Papa holandesa 1 kg",
        brand: null,
        category_id: category.id,
        box_price_cents: null,
        unit_price_cents: 1900,
        units_per_box: null,
      });
      expect(unitOnly).toBeNull();

      const boxOnly = await addAsAdmin({
        name: "Caja sin unidades",
        category_id: category.id,
        box_price_cents: 24000,
      });
      expect(boxOnly).toBeNull();
    });

    it("a product without a name or a category is refused with 23502, a blank name or blank brand with 23514, and an unknown category with 23503", async () => {
      const category = await addCategory();
      const product = {
        name: "Producto de prueba",
        category_id: category.id,
        unit_price_cents: 950,
      };

      expect(await addAsAdmin({ ...product, name: undefined })).toBe(NOT_NULL);
      expect(await addAsAdmin({ ...product, category_id: undefined })).toBe(
        NOT_NULL,
      );
      expect(await addAsAdmin({ ...product, name: "   " })).toBe(CHECK);
      expect(await addAsAdmin({ ...product, brand: "   " })).toBe(CHECK);
      expect(await addAsAdmin({ ...product, category_id: randomUUID() })).toBe(
        FOREIGN_KEY,
      );
    });

    it("Bs 9,50 is stored as 950, 9.5 is refused with 22P02, and a zero or negative box or unit price is refused with 23514", async () => {
      const category = await addCategory();
      const saved = await addProduct(category.id, { unit_price_cents: 950 });
      expect(await readRow("products", saved.id)).toMatchObject({
        unit_price_cents: 950,
      });

      const product = {
        name: "Producto de prueba",
        category_id: category.id,
        box_price_cents: 9600,
        unit_price_cents: 950,
        units_per_box: 12,
      };
      for (const column of ["box_price_cents", "unit_price_cents"]) {
        expect(await addAsAdmin({ ...product, [column]: 9.5 }), column).toBe(
          NOT_A_WHOLE_NUMBER,
        );
        expect(await addAsAdmin({ ...product, [column]: 0 }), column).toBe(
          CHECK,
        );
        expect(await addAsAdmin({ ...product, [column]: -950 }), column).toBe(
          CHECK,
        );
      }
    });

    it("no price, both prices without units per box, and units per box of 1 are refused with 23514, and 2 units are accepted", async () => {
      const category = await addCategory();
      const product = { name: "Producto de prueba", category_id: category.id };
      const both = { box_price_cents: 1800, unit_price_cents: 950 };

      expect(await addAsAdmin(product)).toBe(CHECK);
      expect(await addAsAdmin({ ...product, ...both })).toBe(CHECK);
      expect(await addAsAdmin({ ...product, ...both, units_per_box: 1 })).toBe(
        CHECK,
      );
      expect(
        await addAsAdmin({ ...product, ...both, units_per_box: 2 }),
      ).toBeNull();
    });

    it("updated_at moves forward when the name, brand, category, box price, unit price or units per box changes, and stays the same when an update changes none of them", async () => {
      const category = await addCategory();
      const other = await addCategory();
      const values = {
        name: "Producto de prueba",
        brand: "PIL",
        category_id: category.id,
        box_price_cents: 8400,
        unit_price_cents: 750,
        units_per_box: 12,
      };
      let before = await addProduct(category.id, values);

      const update = async (changes: Partial<Product>) => {
        const { data, error } = await admin
          .from("products")
          .update(changes)
          .eq("id", before.id)
          .select()
          .single();
        expect(error).toBeNull();
        return data as Product;
      };

      const unchanged = await update(values);
      expect(unchanged.updated_at).toBe(before.updated_at);

      const changes: Partial<Product>[] = [
        { name: "Otro nombre" },
        { brand: "Delizia" },
        { category_id: other.id },
        { box_price_cents: 9000 },
        { unit_price_cents: 800 },
        { units_per_box: 24 },
      ];
      for (const change of changes) {
        const after = await update(change);
        expect(
          Date.parse(after.updated_at),
          Object.keys(change).join(),
        ).toBeGreaterThan(Date.parse(before.updated_at));
        before = after;
      }
    });

    it("an Admin who sends their own updated_at when adding or changing a product is refused with 42501", async () => {
      const category = await addCategory();
      const product = await addProduct(category.id);
      const updated_at = "2000-01-01T00:00:00Z";

      expect(
        await addAsAdmin({
          name: "Producto de prueba",
          category_id: category.id,
          unit_price_cents: 950,
          updated_at,
        }),
      ).toBe(PERMISSION_DENIED);

      const { error } = await admin
        .from("products")
        .update({ unit_price_cents: 800, updated_at })
        .eq("id", product.id);
      expect(error?.code).toBe(PERMISSION_DENIED);
      expect(await readRow("products", product.id)).toEqual(product);
    });
  });

  describe("category names (AC-1.5)", () => {
    it("a category with the same name in other capitals, accents or spacing is refused with 23505 when added or renamed, and an empty name or one over 60 characters with 23514", async () => {
      const id = randomUUID();
      await addCategory(`Prueba Lácteos ${id}`);
      const other = await addCategory();
      const add = async (name: string) => {
        const { data, error } = await admin
          .from("categories")
          .insert({ name })
          .select();
        track(data);
        return error?.code ?? null;
      };

      for (const name of [
        `PRUEBA LÁCTEOS ${id}`,
        `prueba lacteos ${id}`,
        `  Prueba   Lácteos ${id}  `,
      ]) {
        expect(await add(name), name).toBe(UNIQUE);
        const renamed = await admin
          .from("categories")
          .update({ name })
          .eq("id", other.id);
        expect(renamed.error?.code, name).toBe(UNIQUE);
      }

      expect(await add("")).toBe(CHECK);
      expect(await add("   ")).toBe(CHECK);
      expect(await add(categoryName().padEnd(61, "x"))).toBe(CHECK);
    });

    it("normalize_text in the database gives the same result as normalizeText in the app for real product names", async () => {
      // A computed path, so a missing module fails only this test.
      const searchText = pathToFileURL(
        path.join(root, "src/lib/search-text.ts"),
      ).href;
      const { normalizeText } = (await import(
        /* @vite-ignore */ searchText
      )) as { normalizeText: (text: string) => string };

      for (const raw of [
        "Azúcar extrafina Guabirá 1 kg",
        "Aceite Fino Clásico 900 ml",
        "Pañales Huggies Natural Care XXG, 2 paquetes de 38 unidades",
        "Cerveza Paceña Pilsener lata 440 ml",
        "Wafer sabor chocolate Mabel's 107 g",
        "Lavandina Bristar 3,8 L",
        "TÉ CON CANELA WINDSOR",
        "  Huevos \t marrones\u00a0grandes\r\n Sofía  ",
      ]) {
        const { data, error } = await admin.rpc("normalize_text", { raw });
        expect(error).toBeNull();
        expect(data, raw).toBe(normalizeText(raw));
      }
    });
  });

  describe("access (AC-1.6 and AC-1.7)", () => {
    it("an active Admin and an active Helper read products and categories", async () => {
      const category = await addCategory();
      const product = await addProduct(category.id);

      for (const client of [admin, helper]) {
        const categories = await client
          .from("categories")
          .select()
          .eq("id", category.id);
        expect(categories.error).toBeNull();
        expect(categories.data).toEqual([category]);

        const products = await client
          .from("products")
          .select()
          .eq("id", product.id);
        expect(products.error).toBeNull();
        expect(products.data).toEqual([product]);
      }
    });

    it("a deactivated Helper and a deactivated Admin get no rows, and someone signed out is refused with 42501", async () => {
      const category = await addCategory();
      await addProduct(category.id);

      for (const table of ["categories", "products"]) {
        for (const client of [goneHelper, goneAdmin]) {
          const { data, error } = await client.from(table).select();
          expect(error).toBeNull();
          expect(data).toEqual([]);
        }
        const signedOut = await anonClient().from(table).select();
        expect(signedOut.error?.code).toBe(PERMISSION_DENIED);
        expect(signedOut.data).toBeNull();
      }
    });

    /** Tries every write and checks the database refused each one. */
    async function expectNoWrites(client: SupabaseClient) {
      const category = await addCategory();
      // No product uses it, so only the access rules can stop a delete.
      const unused = await addCategory();
      const product = await addProduct(category.id);

      const newCategory = await client
        .from("categories")
        .insert({ name: categoryName() });
      expect(newCategory.error?.code).toBe(PERMISSION_DENIED);

      const newProduct = await client.from("products").insert({
        name: "Producto de prueba",
        category_id: category.id,
        unit_price_cents: 950,
      });
      expect(newProduct.error?.code).toBe(PERMISSION_DENIED);

      const attempts = [
        client
          .from("categories")
          .update({ name: categoryName() })
          .eq("id", unused.id)
          .select(),
        client.from("categories").delete().eq("id", unused.id).select(),
        client
          .from("products")
          .update({ unit_price_cents: 1 })
          .eq("id", product.id)
          .select(),
        client.from("products").delete().eq("id", product.id).select(),
      ];
      for (const attempt of attempts) {
        const { data, error } = await attempt;
        expect(error).toBeNull();
        expect(data).toEqual([]);
      }

      expect(await readRow("categories", unused.id)).toEqual(unused);
      expect(await readRow("products", product.id)).toEqual(product);
      const inCategory = await service
        .from("products")
        .select("id")
        .eq("category_id", category.id);
      expect(inCategory.data).toEqual([{ id: product.id }]);
    }

    it("a Helper can't insert, change or delete a product or a category: inserts return 42501, updates and deletes touch no row, and the saved rows stay the same", async () => {
      await expectNoWrites(helper);
    });

    it("an active Admin can insert, change and delete a product and a category, and a deactivated Admin can't", async () => {
      const category = await admin
        .from("categories")
        .insert({ name: categoryName() })
        .select()
        .single();
      expect(category.error).toBeNull();
      track(category.data);
      const categoryId = (category.data as Category).id;

      const product = await admin
        .from("products")
        .insert({
          name: "Producto de prueba",
          category_id: categoryId,
          unit_price_cents: 950,
        })
        .select()
        .single();
      expect(product.error).toBeNull();
      const productId = (product.data as Product).id;

      const name = categoryName();
      const renamed = await admin
        .from("categories")
        .update({ name })
        .eq("id", categoryId);
      expect(renamed.error).toBeNull();
      expect(await readRow("categories", categoryId)).toMatchObject({ name });

      const repriced = await admin
        .from("products")
        .update({ unit_price_cents: 800 })
        .eq("id", productId);
      expect(repriced.error).toBeNull();
      expect(await readRow("products", productId)).toMatchObject({
        unit_price_cents: 800,
      });

      const noProduct = await admin
        .from("products")
        .delete()
        .eq("id", productId);
      expect(noProduct.error).toBeNull();
      expect(await readRow("products", productId)).toBeNull();

      const noCategory = await admin
        .from("categories")
        .delete()
        .eq("id", categoryId);
      expect(noCategory.error).toBeNull();
      expect(await readRow("categories", categoryId)).toBeNull();

      await expectNoWrites(goneAdmin);
    });

    // The products part of AC-5.6.
    it("deleting a category that a product uses is refused with 23503 and both rows stay", async () => {
      const category = await addCategory();
      const product = await addProduct(category.id);

      const { error } = await admin
        .from("categories")
        .delete()
        .eq("id", category.id);

      expect(error?.code).toBe(FOREIGN_KEY);
      expect(await readRow("categories", category.id)).toEqual(category);
      expect(await readRow("products", product.id)).toEqual(product);
    });
  });

  // These run in one transaction that is always rolled back, so the local
  // database is left as it was.
  describe("sample data (AC-1.8)", () => {
    it("seed.sql loads 25 sample products in 6 categories with every case, and loading it twice adds nothing", () => {
      const seed = readSql("seed.sql");
      const output = psql(`
        begin;
        set local lock_timeout = '10s';
        delete from public.products;
        delete from public.categories;
        ${seed}
        ${seed}
        select jsonb_build_object(
          'categories', (select count(*) from public.categories),
          'products', (select jsonb_agg(to_jsonb(p)) from public.products p));
        rollback;
      `);

      const loaded = JSON.parse(output.at(-1) ?? "") as {
        categories: number;
        products: Product[];
      };
      expect(loaded.categories).toBe(6);
      expect(loaded.products).toHaveLength(25);

      const cases: Record<string, (product: Product) => boolean> = {
        "box and unit price": (p) =>
          p.box_price_cents !== null && p.unit_price_cents !== null,
        "unit price only": (p) => p.box_price_cents === null,
        "box price only": (p) => p.unit_price_cents === null,
        "a long name": (p) => p.name.length > 80,
        "an accented name": (p) => /[áéíóúñ]/i.test(p.name),
        "no brand": (p) => p.brand === null,
      };
      for (const [what, matches] of Object.entries(cases)) {
        expect(loaded.products.some(matches), what).toBe(true);
      }
    });

    it("loading the printed sample data again adds nothing and changes no product, category or account", async () => {
      // A computed path, so a missing script fails only this test.
      const script = pathToFileURL(
        path.join(root, "scripts/sample-data.mjs"),
      ).href;
      const { sampleData } = (await import(/* @vite-ignore */ script)) as {
        sampleData: (seed: string) => string;
      };
      const samples = sampleData(readSql("seed.sql"));

      const snapshot = `
        select jsonb_build_object(
          'products', (select jsonb_agg(to_jsonb(p) order by p.id)
            from public.products p),
          'categories', (select jsonb_agg(to_jsonb(c) order by c.id)
            from public.categories c),
          'profiles', (select jsonb_agg(jsonb_build_object(
              'id', id, 'role', role, 'active', active) order by id)
            from public.profiles),
          'users', (select count(*) from auth.users));`;
      const name = categoryName();

      // Repeatable read: accounts that other test files make meanwhile don't
      // change the counts.
      const output = psql(`
        begin isolation level repeatable read;
        set local lock_timeout = '10s';
        ${samples}
        insert into public.categories (name) values ('${name}');
        insert into public.products (name, category_id, unit_price_cents)
          select 'Producto de prueba', id, 950
          from public.categories where name = '${name}';
        update public.products set unit_price_cents = 999
          where id = '${FIRST_SAMPLE_ID}';
        ${snapshot}
        ${samples}
        ${snapshot}
        rollback;
      `);

      expect(output).toHaveLength(2);
      const [first, second] = output.map(
        (line) => JSON.parse(line) as { products: Product[] },
      );
      expect(
        first.products.find((product) => product.id === FIRST_SAMPLE_ID),
      ).toMatchObject({ unit_price_cents: 999 });
      expect(second).toEqual(first);
    });
  });

  describe("rollback file", () => {
    it("the rollback removes both tables and both functions, and the migration applies again after it", () => {
      const found = `
        to_regclass('public.categories') is not null,
        to_regclass('public.products') is not null,
        to_regprocedure('public.is_active_user()') is not null,
        to_regprocedure('public.normalize_text(text)') is not null`;

      const output = psql(`
        begin;
        set local lock_timeout = '10s';
        -- The store settings' policies depend on is_active_user(), so its
        -- rollback runs first.
        ${readSql("rollbacks/20270101130000_store_settings.sql")}
        ${readSql(`rollbacks/${MIGRATION}`)}
        select 'removed', ${found};
        ${readSql(`migrations/${MIGRATION}`)}
        select 'applied', ${found};
        rollback;
      `);

      expect(output).toEqual(["removed|f|f|f|f", "applied|t|t|t|t"]);
    });
  });
});
