// @vitest-environment node
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createAdminClient } from "./admin";

// Database test: runs only when SUPABASE_DB_TESTS=1 (see connection.db.test.ts).
// Covers the manage-people migration on the shared local database: the name
// copied from Google, the two role functions and the written rollback (#115).
const runDbTests = process.env.SUPABASE_DB_TESTS === "1";

const MIGRATION = "20261231060000_manage_people.sql";
const PERMISSION_DENIED = "42501";
const PASSWORD = `Db-test-${randomUUID()}`;

type Person = { id: string; email: string; client: SupabaseClient };
type Profile = {
  role: string;
  active: boolean;
  full_name?: string | null;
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

const literal = (value: unknown) =>
  `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;

describe.skipIf(!runDbTests)("managing people", () => {
  const createdIds: string[] = [];
  let service: SupabaseClient;

  async function createAccount(metadata?: Record<string, string>) {
    const email = `db-test-${randomUUID()}@example.com`;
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

  async function createPerson(
    changes?: Partial<Pick<Profile, "role" | "active">>,
  ): Promise<Person> {
    const account = await createAccount();
    const person = { ...account, client: await signIn(account.email) };
    if (changes) {
      const { error } = await service
        .from("profiles")
        .update(changes)
        .eq("id", account.id);
      if (error) throw error;
    }
    return person;
  }

  async function readProfile(id: string): Promise<Profile> {
    const { data, error } = await service
      .from("profiles")
      .select("*")
      .eq("id", id)
      .single();
    if (error) throw error;
    return data as Profile;
  }

  /** What Google sends about a person, as the login service stores it. */
  function addGoogleIdentity(
    account: { id: string; email: string },
    name: string,
  ) {
    const sub = randomUUID();
    psql(`
      insert into auth.identities
        (provider_id, user_id, identity_data, provider,
         last_sign_in_at, created_at, updated_at)
      values ('${sub}', '${account.id}',
        ${literal({ sub, email: account.email, full_name: name, name })},
        'google', now(), now(), now());
    `);
  }

  function renameInGoogle(id: string, name: string) {
    psql(`
      update auth.identities
      set identity_data = identity_data || ${literal({ full_name: name, name })},
          updated_at = now()
      where user_id = '${id}' and provider = 'google';
    `);
  }

  beforeAll(() => {
    service = createAdminClient() as unknown as SupabaseClient;
  });

  afterAll(async () => {
    await Promise.all(
      createdIds.map((id) => service.auth.admin.deleteUser(id)),
    );
  });

  it("signing in copies the current Google name to the profile, a later sign-in updates it, and a name the person typed in their own sign-up details is ignored", async () => {
    const typed = { full_name: "Nombre Inventado", name: "Nombre Inventado" };
    const account = await createAccount(typed);
    addGoogleIdentity(account, "Rosa Quispe Vargas");

    await signIn(account.email);
    expect((await readProfile(account.id)).full_name).toBe(
      "Rosa Quispe Vargas",
    );

    renameInGoogle(account.id, "Rosa Quispe de Mamani");
    const client = await signIn(account.email);
    expect((await readProfile(account.id)).full_name).toBe(
      "Rosa Quispe de Mamani",
    );

    // Their own account details are theirs to edit, so they don't count.
    const { error } = await client.auth.updateUser({ data: typed });
    expect(error).toBeNull();
    await signIn(account.email);
    expect((await readProfile(account.id)).full_name).toBe(
      "Rosa Quispe de Mamani",
    );

    const withoutGoogle = await createAccount(typed);
    await signIn(withoutGoogle.email);
    expect((await readProfile(withoutGoogle.id)).full_name).toBeNull();
  });

  it("an active Admin changes a role with set_person_role, and a deactivated person's role can't change", async () => {
    const boss = await createPerson({ role: "admin" });
    const helper = await createPerson();
    const gone = await createPerson({ active: false });
    const setRole = (id: string, role: string) =>
      boss.client.rpc("set_person_role", { person_id: id, new_role: role });

    expect((await setRole(helper.id, "admin")).error).toBeNull();
    expect((await readProfile(helper.id)).role).toBe("admin");
    expect((await setRole(helper.id, "helper")).error).toBeNull();
    expect((await readProfile(helper.id)).role).toBe("helper");

    expect((await setRole(gone.id, "admin")).error?.code).toBe("P0002");
    expect(await readProfile(gone.id)).toMatchObject({
      role: "helper",
      active: false,
    });
  });

  it("a Helper, a deactivated Admin and someone not signed in are denied set_person_role and set_person_active with 42501", async () => {
    const helper = await createPerson();
    const gone = await createPerson({ role: "admin", active: false });
    const target = await createPerson();
    const before = await readProfile(target.id);

    for (const client of [helper.client, gone.client, anonClient()]) {
      const role = await client.rpc("set_person_role", {
        person_id: target.id,
        new_role: "admin",
      });
      expect(role.error?.code).toBe(PERMISSION_DENIED);
      const active = await client.rpc("set_person_active", {
        person_id: target.id,
        new_active: false,
      });
      expect(active.error?.code).toBe(PERMISSION_DENIED);
    }
    expect(await readProfile(target.id)).toEqual(before);
  });

  // Everything happens in one transaction that is always rolled back, so the
  // local database is left as it was.
  it("the rollback removes the column, functions and triggers, and the migration applies again after it", () => {
    const supabaseDir = path.resolve(__dirname, "../../../supabase");
    const read = (folder: string) =>
      readFileSync(path.join(supabaseDir, folder, MIGRATION), "utf8");

    const found = `
      exists (select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'profiles'
          and column_name = 'full_name'),
      to_regprocedure('public.copy_google_name()') is not null,
      to_regprocedure('public.keep_last_admin()') is not null,
      to_regprocedure('public.set_person_role(uuid, text)') is not null,
      to_regprocedure('public.set_person_active(uuid, boolean)') is not null,
      exists (select 1 from pg_trigger
        where tgname = 'on_auth_user_signed_in'
          and tgrelid = 'auth.users'::regclass),
      exists (select 1 from pg_trigger
        where tgname = 'profiles_keep_last_admin'
          and tgrelid = 'public.profiles'::regclass)`;

    const output = psql(`
      begin;
      set local lock_timeout = '10s';
      ${read("rollbacks")}
      select 'removed', ${found};
      ${read("migrations")}
      select 'applied', ${found};
      rollback;
    `);

    expect(output).toEqual(["removed|f|f|f|f|f|f|f", "applied|t|t|t|t|t|t|t"]);
  });
});
