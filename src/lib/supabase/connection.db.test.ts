import { createClient as createPlainClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import type { Database } from "@/lib/database.types";

import { createAdminClient } from "./admin";
import { createClient as createBrowserClient } from "./client";

// Database test (*.db.test.ts): runs only when SUPABASE_DB_TESTS=1 and the
// Supabase env variables point at a running local Supabase (`pnpm db:start`).
// CI starts one in the unit job. Elsewhere it is skipped.
const runDbTests = process.env.SUPABASE_DB_TESTS === "1";

// graphql_public.graphql is a database function every Supabase project has,
// even before the app has tables. Calling it runs SQL in Postgres, so an
// answer without an error proves the client got through the API to the
// database and back.
const PING = { query: "{ __typename }" };

describe.skipIf(!runDbTests)("local Supabase connection", () => {
  it("the browser client reaches the database with the anon key", async () => {
    const { data, error } = await createBrowserClient()
      .schema("graphql_public")
      .rpc("graphql", PING);
    expect(error).toBeNull();
    expect(data).toBeTypeOf("object");
  });

  it("the admin client reaches the database with the service-role key", async () => {
    const { data, error } = await createAdminClient()
      .schema("graphql_public")
      .rpc("graphql", PING);
    expect(error).toBeNull();
    expect(data).toBeTypeOf("object");
  });

  it("a wrong key is turned away", async () => {
    const wrong = createPlainClient<Database>(
      process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
      "not-a-valid-key",
      { auth: { persistSession: false } },
    );
    const { error } = await wrong.schema("graphql_public").rpc("graphql", PING);
    expect(error).not.toBeNull();
  });

  it("only the admin client can use the Auth admin API", async () => {
    const admin = await createAdminClient().auth.admin.listUsers();
    expect(admin.error).toBeNull();

    const anon = await createBrowserClient().auth.admin.listUsers();
    expect(anon.error).not.toBeNull();
  });
});
