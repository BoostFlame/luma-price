// @vitest-environment node
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { createClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it } from "vitest";

import type { Database } from "../src/lib/database.types";
import { createFirstAdmin } from "./first-admin.mjs";

// Database test: runs only when SUPABASE_DB_TESTS=1 (local Supabase).
const script = path.resolve(__dirname, "first-admin.mjs");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const noSession = {
  auth: { persistSession: false, autoRefreshToken: false },
};

describe.skipIf(process.env.SUPABASE_DB_TESTS !== "1")(
  "first admin on the local database (AC-4.4)",
  () => {
    const emails: string[] = [];
    const tempDirs: string[] = [];
    const service = () => createClient<Database>(url, serviceKey, noSession);
    const newEmail = () => {
      const email = `first-admin-${randomUUID()}@example.com`;
      emails.push(email);
      return email;
    };

    async function signInAndReadRole(email: string, password: string) {
      const client = createClient<Database>(
        url,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
        noSession,
      );
      const signIn = await client.auth.signInWithPassword({ email, password });
      expect(signIn.error).toBeNull();
      const { data } = await client
        .from("profiles")
        .select("role, active")
        .eq("id", signIn.data.user?.id ?? "")
        .single();
      return data;
    }

    afterAll(async () => {
      tempDirs.forEach((dir) => rmSync(dir, { recursive: true, force: true }));
      const { data } = await service()
        .from("profiles")
        .select("id")
        .in("email", emails);
      await Promise.all(
        (data ?? []).map(({ id }) => service().auth.admin.deleteUser(id)),
      );
    });

    it("creates an active Admin who can sign in, and can run again", async () => {
      const email = newEmail();
      const result = await createFirstAdmin(service(), email);
      if (result.status !== "created") throw new Error(result.status);

      expect(await createFirstAdmin(service(), email)).toEqual({
        status: "promoted",
      });
      expect(await signInAndReadRole(email, result.password)).toEqual({
        role: "admin",
        active: true,
      });
    });

    it("promotes an existing Helper and keeps their password", async () => {
      const email = newEmail();
      const password = `Db-test-${randomUUID()}`;
      const { error } = await service().auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });
      expect(error).toBeNull();

      expect(await createFirstAdmin(service(), email)).toEqual({
        status: "promoted",
      });
      expect(await signInAndReadRole(email, password)).toEqual({
        role: "admin",
        active: true,
      });
    });

    it("refuses an old email after the login email changed", async () => {
      const email = newEmail();
      const created = await service().auth.admin.createUser({
        email,
        email_confirm: true,
      });
      const id = created.data.user?.id ?? "";
      const changed = await service().auth.admin.updateUserById(id, {
        email: `changed-${email}`,
        email_confirm: true,
      });
      expect(changed.error).toBeNull();

      await expect(createFirstAdmin(service(), email)).rejects.toThrow(
        "Nothing was changed",
      );
      const { data } = await service()
        .from("profiles")
        .select("role")
        .eq("id", id)
        .single();
      expect(data).toEqual({ role: "helper" });
    });

    it("works as a command and never prints the key", () => {
      const email = newEmail();
      const dir = mkdtempSync(path.join(tmpdir(), "first-admin-db-"));
      tempDirs.push(dir);
      const file = path.join(dir, "local.env");
      writeFileSync(
        file,
        `NEXT_PUBLIC_SUPABASE_URL=${url}\nSUPABASE_SERVICE_ROLE_KEY=${serviceKey}\n`,
      );
      const output = execFileSync(
        process.execPath,
        [script, email, "--env", file],
        { encoding: "utf8" },
      );
      expect(output).toContain(`Database: ${url}`);
      expect(output).toMatch(/Password: [\w-]{24}/);
      expect(output).not.toContain(serviceKey);
    });
  },
);
