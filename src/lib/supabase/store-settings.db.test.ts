// @vitest-environment node
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { createAdminClient } from "./admin";

// Database test: runs only when SUPABASE_DB_TESTS=1 (see connection.db.test.ts).
// Covers the store settings migration, its access rules and the written
// rollback (spec 002, US-2).
const runDbTests = process.env.SUPABASE_DB_TESTS === "1";

const MIGRATION = "20270101130000_store_settings.sql";
const PERMISSION_DENIED = "42501";
const NOT_NULL = "23502";
const UNIQUE = "23505";
const CHECK = "23514";
const PASSWORD = `Db-test-${randomUUID()}`;

const root = path.resolve(__dirname, "../../..");
const readSql = (file: string) =>
  readFileSync(path.join(root, "supabase", file), "utf8");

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

describe.skipIf(!runDbTests)("store settings", () => {
  const accountIds: string[] = [];
  const categoryIds: string[] = [];
  let originalCurrency: string | undefined;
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

  /** The saved settings rows, as the server's own key sees them. */
  async function readSettings() {
    const { data } = await service.from("store_settings").select();
    return data;
  }

  const setCurrency = (client: SupabaseClient, currency: string | null) =>
    client.from("store_settings").update({ currency }).eq("id", true).select();

  const addRow = (client: SupabaseClient, id = true) =>
    client.from("store_settings").insert({ id });

  const deleteRow = (client: SupabaseClient) =>
    client.from("store_settings").delete().eq("id", true);

  beforeAll(async () => {
    service = createAdminClient() as unknown as SupabaseClient;
    admin = await createPerson("admin");
    helper = await createPerson("helper");
    goneHelper = await createPerson("helper", false);
    goneAdmin = await createPerson("admin", false);
    originalCurrency = (await readSettings())?.[0]?.currency;
  });

  afterEach(async () => {
    if (originalCurrency) await setCurrency(service, originalCurrency);
  });

  afterAll(async () => {
    await service.from("products").delete().in("category_id", categoryIds);
    await service.from("categories").delete().in("id", categoryIds);
    await Promise.all(
      accountIds.map((id) => service.auth.admin.deleteUser(id)),
    );
  });

  it("changing the currency from BOB to USD leaves a saved product's prices and last-updated date the same", async () => {
    const category = await service
      .from("categories")
      .insert({ name: `Prueba ${randomUUID()}` })
      .select()
      .single();
    expect(category.error).toBeNull();
    categoryIds.push(category.data.id);
    const product = await service
      .from("products")
      .insert({
        name: "Producto de prueba",
        category_id: category.data.id,
        box_price_cents: 8400,
        unit_price_cents: 750,
        units_per_box: 12,
      })
      .select()
      .single();
    expect(product.error).toBeNull();

    for (const currency of ["BOB", "USD"]) {
      const changed = await setCurrency(admin, currency);
      expect(changed.error).toBeNull();
      expect(changed.data).toEqual([{ id: true, currency }]);
    }

    const after = await service
      .from("products")
      .select()
      .eq("id", product.data.id)
      .single();
    expect(after.error).toBeNull();
    expect(after.data).toEqual(product.data);
  });

  it("there is exactly one settings row, a second one with id true is refused with 23505 and one with id false with 23514", async () => {
    const rows = await service.from("store_settings").select();
    expect(rows.error).toBeNull();
    expect(rows.data).toEqual([{ id: true, currency: expect.any(String) }]);

    expect((await addRow(service, true)).error?.code).toBe(UNIQUE);
    expect((await addRow(service, false)).error?.code).toBe(CHECK);
    expect(await readSettings()).toEqual(rows.data);
  });

  it("an Admin can save every currency in CURRENCIES, while EUR, bob and an empty text are refused with 23514 and null with 23502", async () => {
    // A computed path, so a missing module fails only this test.
    const modulePath = pathToFileURL(
      path.join(root, "src/lib/money/format-price.ts"),
    ).href;
    const { CURRENCIES } = (await import(/* @vite-ignore */ modulePath)) as {
      CURRENCIES: readonly string[];
    };
    expect([...CURRENCIES]).toEqual(["BOB", "USD"]);

    for (const currency of CURRENCIES) {
      const { data, error } = await setCurrency(admin, currency);
      expect(error, currency).toBeNull();
      expect(data).toEqual([{ id: true, currency }]);
    }

    const saved = await readSettings();
    for (const currency of ["EUR", "bob", ""]) {
      const { error } = await setCurrency(admin, currency);
      expect(error?.code, currency).toBe(CHECK);
    }
    expect((await setCurrency(admin, null)).error?.code).toBe(NOT_NULL);
    expect(await readSettings()).toEqual(saved);
  });

  it("an active Admin and an active Helper read the settings row, a deactivated Helper and a deactivated Admin get no rows, and someone signed out is refused with 42501", async () => {
    for (const client of [admin, helper]) {
      const { data, error } = await client.from("store_settings").select();
      expect(error).toBeNull();
      expect(data).toEqual([{ id: true, currency: expect.any(String) }]);
    }

    for (const client of [goneHelper, goneAdmin]) {
      const { data, error } = await client.from("store_settings").select();
      expect(error).toBeNull();
      expect(data).toEqual([]);
    }

    const signedOut = await anonClient().from("store_settings").select();
    expect(signedOut.error?.code).toBe(PERMISSION_DENIED);
    expect(signedOut.data).toBeNull();
  });

  it("a Helper can't change the settings row: an update touches no row, an insert and a delete are refused with 42501, and the saved row stays the same", async () => {
    await setCurrency(service, "BOB");
    const before = await readSettings();

    const changed = await setCurrency(helper, "USD");
    expect(changed.error).toBeNull();
    expect(changed.data).toEqual([]);
    expect((await addRow(helper)).error?.code).toBe(PERMISSION_DENIED);
    expect((await deleteRow(helper)).error?.code).toBe(PERMISSION_DENIED);

    expect(before).toEqual([{ id: true, currency: "BOB" }]);
    expect(await readSettings()).toEqual(before);
  });

  it("an active Admin can change the currency but can't add or delete the row, and a deactivated Helper, a deactivated Admin and someone signed out can't change anything", async () => {
    await setCurrency(service, "BOB");

    const changed = await setCurrency(admin, "USD");
    expect(changed.error).toBeNull();
    expect(changed.data).toEqual([{ id: true, currency: "USD" }]);
    expect((await addRow(admin)).error?.code).toBe(PERMISSION_DENIED);
    expect((await deleteRow(admin)).error?.code).toBe(PERMISSION_DENIED);

    for (const client of [goneHelper, goneAdmin]) {
      const attempt = await setCurrency(client, "BOB");
      expect(attempt.error).toBeNull();
      expect(attempt.data).toEqual([]);
      expect((await addRow(client)).error?.code).toBe(PERMISSION_DENIED);
      expect((await deleteRow(client)).error?.code).toBe(PERMISSION_DENIED);
    }

    const signedOut = anonClient();
    expect((await setCurrency(signedOut, "BOB")).error?.code).toBe(
      PERMISSION_DENIED,
    );
    expect((await addRow(signedOut)).error?.code).toBe(PERMISSION_DENIED);
    expect((await deleteRow(signedOut)).error?.code).toBe(PERMISSION_DENIED);

    expect(await readSettings()).toEqual([{ id: true, currency: "USD" }]);
  });

  // One transaction that is always rolled back, so the local database is left
  // as it was.
  describe("rollback file", () => {
    it("the rollback removes the table, and the migration applies again after it with one row in BOB", () => {
      const output = psql(`
        begin;
        set local lock_timeout = '10s';
        ${readSql(`rollbacks/${MIGRATION}`)}
        select 'removed', to_regclass('public.store_settings') is null;
        ${readSql(`migrations/${MIGRATION}`)}
        select 'applied', count(*), min(currency) from public.store_settings;
        rollback;
      `);

      expect(output).toEqual(["removed|t", "applied|1|BOB"]);
    });
  });
});
