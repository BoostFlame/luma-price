// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import type { Database } from "@/lib/database.types";

// Database test: runs only when SUPABASE_DB_TESTS=1 (see connection.db.test.ts).
// Covers the keep_alive() migration and its written rollback (spec 001, US-7).
const runDbTests = process.env.SUPABASE_DB_TESTS === "1";

const MIGRATION = "20261231050000_keep_alive.sql";

describe.skipIf(!runDbTests)("keep_alive()", () => {
  it('answers "ok" to someone not signed in', async () => {
    const client = createClient<Database>(
      process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const { data, error } = await client.rpc("keep_alive");
    expect(error).toBeNull();
    expect(data).toBe("ok");
  });

  // One transaction that is always rolled back, so the local database is left
  // as it was.
  it("can be applied twice, only anon can call it, and the rollback removes it", () => {
    const supabaseDir = path.resolve(__dirname, "../../../supabase");
    const read = (folder: string) =>
      readFileSync(path.join(supabaseDir, folder, MIGRATION), "utf8");
    const mayCall = (role: string) =>
      `has_function_privilege('${role}', 'public.keep_alive()', 'execute')`;

    const output = execFileSync(
      "docker",
      [
        ...["exec", "-i", "supabase_db_luma-price"],
        ...["psql", "-U", "postgres", "-d", "postgres", "-qAt"],
        ...["-v", "ON_ERROR_STOP=1"],
      ],
      {
        input: `
          begin;
          set local lock_timeout = '10s';
          ${read("migrations")}
          ${read("migrations")}
          select 'applied', ${mayCall("anon")}, ${mayCall("authenticated")},
            ${mayCall("service_role")};
          set local role anon;
          select 'answer', public.keep_alive();
          reset role;
          ${read("rollbacks")}
          select 'removed', to_regprocedure('public.keep_alive()') is null;
          rollback;
        `,
        encoding: "utf8",
      },
    )
      .trim()
      .split("\n");

    expect(output).toEqual(["applied|t|f|f", "answer|ok", "removed|t"]);
  });
});
