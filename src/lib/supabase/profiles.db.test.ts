// @vitest-environment node
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Database } from "@/lib/database.types";

import { createAdminClient } from "./admin";

// Database test: runs only when SUPABASE_DB_TESTS=1 (see connection.db.test.ts).
// Covers the profiles migration: the new-user trigger, Row Level Security,
// is_admin() and the written rollback (spec 001, US-4).
const runDbTests = process.env.SUPABASE_DB_TESTS === "1";

const MIGRATION = "20261222120000_profiles_and_roles.sql";
const PERMISSION_DENIED = "42501";
const PASSWORD = `Db-test-${randomUUID()}`;

type Client = SupabaseClient<Database>;
type Person = { id: string; email: string; client: Client };

/** A client of its own for each person, so their sessions don't mix. */
function anonClient(): Client {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

const newEmail = () => `db-test-${randomUUID()}@example.com`;

describe.skipIf(!runDbTests)("profiles and roles", () => {
  const createdIds: string[] = [];
  let service: Client;
  let admin: Person;
  let helper: Person;
  let otherHelper: Person;

  async function createAccount(metadata?: Record<string, string>) {
    const email = newEmail();
    const { data, error } = await service.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: metadata,
    });
    if (error) throw error;
    createdIds.push(data.user.id);
    return { id: data.user.id, email };
  }

  async function signIn(email: string) {
    const client = anonClient();
    const { error } = await client.auth.signInWithPassword({
      email,
      password: PASSWORD,
    });
    if (error) throw error;
    return client;
  }

  async function createPerson(): Promise<Person> {
    const account = await createAccount();
    return { ...account, client: await signIn(account.email) };
  }

  async function setProfile(
    id: string,
    changes: Database["public"]["Tables"]["profiles"]["Update"],
  ) {
    const { data, error } = await service
      .from("profiles")
      .update(changes)
      .eq("id", id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async function readProfile(id: string) {
    const { data, error } = await service
      .from("profiles")
      .select()
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  beforeAll(async () => {
    service = createAdminClient();
    admin = await createPerson();
    await setProfile(admin.id, { role: "admin" });
    helper = await createPerson();
    otherHelper = await createPerson();
  });

  afterAll(async () => {
    await Promise.all(
      createdIds.map((id) => service.auth.admin.deleteUser(id)),
    );
  });

  describe("new accounts (AC-4.1)", () => {
    it("get an active Helper profile with their email", async () => {
      const account = await createAccount();
      expect(await readProfile(account.id)).toMatchObject({
        email: account.email,
        role: "helper",
        active: true,
      });
    });

    it("cannot choose their own role through sign-up details", async () => {
      const account = await createAccount({ role: "admin" });
      expect(await readProfile(account.id)).toMatchObject({ role: "helper" });
    });

    it("lose their profile when the account is deleted", async () => {
      const account = await createAccount();
      const { error } = await service.auth.admin.deleteUser(account.id);
      expect(error).toBeNull();
      expect(await readProfile(account.id)).toBeNull();
    });

    it("cannot be created by the public: an unknown email leaves no account and no profile", async () => {
      const email = newEmail();
      const { data, error } = await anonClient().auth.signUp({
        email,
        password: PASSWORD,
      });
      if (data.user) createdIds.push(data.user.id);
      expect(error?.code).toBe("signup_disabled");

      const profiles = await service
        .from("profiles")
        .select("id")
        .eq("email", email);
      expect(profiles.error).toBeNull();
      expect(profiles.data).toEqual([]);

      const users = await service.auth.admin.listUsers({ perPage: 1000 });
      expect(users.error).toBeNull();
      expect(users.data.users.map((user) => user.email)).not.toContain(email);
    });
  });

  describe("writing (AC-4.2)", () => {
    it.each([
      ["their own role", () => helper.id, { role: "admin" as const }],
      ["their own active flag", () => helper.id, { active: false }],
      ["another person's profile", () => otherHelper.id, { active: false }],
    ])("a Helper is denied updating %s", async (_what, target, changes) => {
      const before = await readProfile(target());
      const { error } = await helper.client
        .from("profiles")
        .update(changes)
        .eq("id", target());
      expect(error?.code).toBe(PERMISSION_DENIED);
      expect(await readProfile(target())).toEqual(before);
    });

    it("a Helper is denied inserting a profile", async () => {
      const id = randomUUID();
      const { error } = await helper.client
        .from("profiles")
        .insert({ id, email: newEmail(), role: "admin" });
      expect(error?.code).toBe(PERMISSION_DENIED);
      expect(await readProfile(id)).toBeNull();
    });

    it("a Helper is denied deleting a profile", async () => {
      const { error } = await helper.client
        .from("profiles")
        .delete()
        .eq("id", otherHelper.id);
      expect(error?.code).toBe(PERMISSION_DENIED);
      expect(await readProfile(otherHelper.id)).not.toBeNull();
    });

    // Role changes arrive with the last-admin guard (Login and roles epic).
    it("an Admin cannot change a profile through the public API yet", async () => {
      const { error } = await admin.client
        .from("profiles")
        .update({ role: "admin" })
        .eq("id", helper.id);
      expect(error?.code).toBe(PERMISSION_DENIED);
      expect(await readProfile(helper.id)).toMatchObject({ role: "helper" });
    });

    it("moves updated_at forward on a change", async () => {
      const before = await readProfile(otherHelper.id);
      const after = await setProfile(otherHelper.id, { active: true });
      expect(Date.parse(after.updated_at)).toBeGreaterThan(
        Date.parse(before?.updated_at ?? ""),
      );
    });
  });

  describe("reading (AC-4.3)", () => {
    it("a Helper gets only their own profile, with their role", async () => {
      const { data, error } = await helper.client
        .from("profiles")
        .select("id, role");
      expect(error).toBeNull();
      expect(data).toEqual([{ id: helper.id, role: "helper" }]);
    });

    it("an active Admin gets the other profiles too", async () => {
      const ids = [admin.id, helper.id, otherHelper.id];
      const { data, error } = await admin.client
        .from("profiles")
        .select("id")
        .in("id", ids);
      expect(error).toBeNull();
      expect(data?.map((row) => row.id).sort()).toEqual([...ids].sort());
    });

    it("someone not signed in is denied", async () => {
      const { data, error } = await anonClient().from("profiles").select();
      expect(error?.code).toBe(PERMISSION_DENIED);
      expect(data).toBeNull();
    });
  });

  describe("is_admin()", () => {
    it("is true for an active Admin and false for a Helper", async () => {
      expect((await admin.client.rpc("is_admin")).data).toBe(true);
      expect((await helper.client.rpc("is_admin")).data).toBe(false);
    });

    it("turns false as soon as an Admin is deactivated", async () => {
      const person = await createPerson();
      await setProfile(person.id, { role: "admin" });
      expect((await person.client.rpc("is_admin")).data).toBe(true);

      await setProfile(person.id, { active: false });

      expect((await person.client.rpc("is_admin")).data).toBe(false);
      const { data } = await person.client.from("profiles").select("id");
      expect(data).toEqual([{ id: person.id }]);
    });

    it("cannot be called by someone not signed in", async () => {
      const { error } = await anonClient().rpc("is_admin");
      expect(error?.code).toBe(PERMISSION_DENIED);
    });
  });

  // AC-4.5. Everything happens in one transaction that is always rolled back,
  // so the local database is left as it was.
  describe("rollback file", () => {
    const supabaseDir = path.resolve(__dirname, "../../../supabase");
    const read = (folder: string, file = MIGRATION) =>
      readFileSync(path.join(supabaseDir, folder, file), "utf8");

    const triggerExists = `exists (
      select 1 from pg_trigger
      where tgname = 'on_auth_user_created' and tgrelid = 'auth.users'::regclass
    )`;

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

    it("removes everything, and the migration applies again after it", () => {
      const output = psql(`
        begin;
        set local lock_timeout = '10s';
        -- The catalog's policies and triggers depend on is_admin() and
        -- set_updated_at(), so its rollback runs first. Before it goes the
        -- store settings rollback, whose policies depend on is_admin() and on
        -- the catalog's is_active_user().
        ${read("rollbacks", "20270101130000_store_settings.sql")}
        ${read("rollbacks", "20270101120000_products_and_categories.sql")}
        ${read("rollbacks")}
        select 'removed',
          to_regclass('public.profiles') is null,
          to_regtype('public.user_role') is null,
          to_regprocedure('public.is_admin()') is null,
          to_regprocedure('public.handle_new_user()') is null,
          to_regprocedure('public.set_updated_at()') is null,
          not ${triggerExists};
        ${read("migrations")}
        select 'applied',
          (select count(*) from auth.users u
            where u.email is not null and not exists
              (select 1 from public.profiles p where p.id = u.id)),
          (select count(*) > 0 from public.profiles),
          ${triggerExists};
        rollback;
      `);

      expect(output).toEqual(["removed|t|t|t|t|t|t", "applied|0|t|t"]);
    });
  });
});
