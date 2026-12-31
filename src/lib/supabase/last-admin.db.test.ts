// @vitest-environment node
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// Database test: runs only when SUPABASE_DB_TESTS=1 (see connection.db.test.ts).
// The shared local database always has other Admins, so each test here works in
// a throwaway database with small stand-ins for the login service's tables, and
// applies the real profile migrations to it (#115).
const runDbTests = process.env.SUPABASE_DB_TESTS === "1";

const FIRST = "20261222120000_profiles_and_roles.sql";
const SECOND = "20261231060000_manage_people.sql";

const migration = (name: string) =>
  readFileSync(
    path.resolve(__dirname, "../../../supabase/migrations", name),
    "utf8",
  );

const STAND_INS = `
  create schema auth;
  create table auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb,
    last_sign_in_at timestamptz
  );
  create table auth.identities (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    provider text not null,
    identity_data jsonb not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    last_sign_in_at timestamptz
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
`;

const psqlArgs = (database: string) => [
  ...["exec", "-i", "supabase_db_luma-price"],
  ...["psql", "-U", "postgres", "-d", database, "-qAt"],
  ...["-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"],
];

/** Runs SQL and returns what it printed, and its error if it failed. */
function run(database: string, sql: string) {
  const result = spawnSync("docker", psqlArgs(database), {
    input: sql,
    encoding: "utf8",
  });
  if (result.error) throw result.error;
  return {
    ok: result.status === 0,
    output: result.stdout.trim(),
    error: result.stderr,
  };
}

function must(database: string, sql: string): string {
  const result = run(database, sql);
  if (!result.ok) throw new Error(result.error);
  return result.output;
}

/** The same, in the background, for two sessions at once. */
function runLater(database: string, sql: string) {
  const child = spawn("docker", psqlArgs(database));
  let error = "";
  child.stderr.on("data", (chunk) => (error += chunk));
  child.stdout.resume();
  const done = new Promise<{ ok: boolean; error: string }>(
    (resolve, reject) => {
      child.on("error", reject);
      child.on("close", (status) => resolve({ ok: status === 0, error }));
    },
  );
  child.stdin.end(sql);
  return done;
}

async function withDatabase(test: (database: string) => Promise<void> | void) {
  const database = `last_admin_${randomUUID().replaceAll("-", "")}`;
  must("postgres", `create database ${database} template template0;`);
  try {
    must(database, STAND_INS);
    await test(database);
  } finally {
    must("postgres", `drop database ${database} with (force);`);
  }
}

const addUser = (database: string, id: string) =>
  must(
    database,
    `insert into auth.users (id, email) values ('${id}', '${id}@example.com');`,
  );

/** SQL run the way the API runs it for a signed-in person. */
const as = (id: string, sql: string) => `
  set role authenticated;
  set request.jwt.claim.sub = '${id}';
  ${sql}
`;

const setRole = (id: string, role: string) =>
  `select public.set_person_role('${id}', '${role}');`;
const setActive = (id: string, active: boolean) =>
  `select public.set_person_active('${id}', ${active});`;

const activeAdmins = (database: string) =>
  must(
    database,
    "select id from public.profiles where role = 'admin' and active;",
  )
    .split("\n")
    .filter(Boolean);

function twoAdmins(database: string) {
  must(database, migration(FIRST));
  must(database, migration(SECOND));
  const ids = [randomUUID(), randomUUID()] as const;
  for (const id of ids) addUser(database, id);
  must(database, "update public.profiles set role = 'admin';");
  return ids;
}

describe.skipIf(!runDbTests)("the last active Admin", () => {
  it("the migration fills in the Google name of existing accounts and leaves the others empty", async () => {
    await withDatabase((database) => {
      must(database, migration(FIRST));

      const identity = (provider: string, data: Record<string, string>) => {
        const id = randomUUID();
        addUser(database, id);
        must(
          database,
          `insert into auth.identities (user_id, provider, identity_data)
           values ('${id}', '${provider}', '${JSON.stringify(data)}');`,
        );
        return id;
      };
      const full = identity("google", { full_name: "  Rosa Quispe  " });
      const onlyName = identity("google", { name: "Luis Condori" });
      const long = identity("google", { full_name: "a".repeat(250) });
      const empty = identity("google", { full_name: "   " });
      const password = identity("email", { full_name: "Nombre Inventado" });
      const typed = randomUUID();
      addUser(database, typed);
      must(
        database,
        `update auth.users
         set raw_user_meta_data = '{"full_name": "Nombre Inventado"}'
         where id = '${typed}';`,
      );

      must(database, migration(SECOND));

      const name = (id: string) =>
        must(
          database,
          `select coalesce(full_name, '<empty>') from public.profiles
           where id = '${id}';`,
        );
      expect(name(full)).toBe("Rosa Quispe");
      expect(name(onlyName)).toBe("Luis Condori");
      expect(name(long)).toBe("a".repeat(200));
      for (const id of [empty, password, typed]) {
        expect(name(id)).toBe("<empty>");
      }
    });
  });

  it("the last active Admin can't be demoted or deactivated, through the functions or with a direct update", async () => {
    await withDatabase((database) => {
      const [first, second] = twoAdmins(database);

      // With another active Admin, one of them may be deactivated.
      must(database, as(first, setActive(second, false)));
      expect(activeAdmins(database)).toEqual([first]);

      for (const sql of [
        as(first, setRole(first, "helper")),
        as(first, setActive(first, false)),
        `update public.profiles set role = 'helper' where id = '${first}';`,
        `update public.profiles set active = false where id = '${first}';`,
      ]) {
        const result = run(database, sql);
        expect(result.ok, sql).toBe(false);
        expect(result.error, sql).toContain("LP001");
        expect(activeAdmins(database), sql).toEqual([first]);
      }

      // Once there is a second one again, stepping down works.
      must(database, as(first, setActive(second, true)));
      must(database, as(first, setRole(first, "helper")));
      expect(activeAdmins(database)).toEqual([second]);
    });
  });

  it("when two Admins step down at the same time, exactly one succeeds and one active Admin is left", async () => {
    await withDatabase(async (database) => {
      const [first, second] = twoAdmins(database);

      // The first session steps down and keeps its transaction open.
      const one = runLater(
        database,
        as(
          first,
          `begin;
           ${setRole(first, "helper")}
           select pg_sleep(3);
           commit;`,
        ),
      );
      const held = () =>
        must(
          database,
          `select count(*) from pg_locks l
           join pg_database d on d.oid = l.database
           where l.locktype = 'advisory' and l.granted
             and d.datname = current_database();`,
        );
      await expect.poll(held, { timeout: 10_000, interval: 100 }).toBe("1");

      const two = runLater(database, as(second, setRole(second, "helper")));
      const [firstResult, secondResult] = await Promise.all([one, two]);

      expect(firstResult.ok, firstResult.error).toBe(true);
      expect(secondResult.ok).toBe(false);
      expect(secondResult.error).toContain("LP001");
      expect(activeAdmins(database)).toEqual([second]);
    });
  }, 30_000);
});
