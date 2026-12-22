// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { createClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it, vi } from "vitest";

import type { Database } from "../src/lib/database.types";
import { createFirstAdmin, parseArgs } from "./first-admin.mjs";

const script = path.resolve(__dirname, "first-admin.mjs");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const noSession = {
  auth: { persistSession: false, autoRefreshToken: false },
};

const tempDir = mkdtempSync(path.join(tmpdir(), "first-admin-"));
afterAll(() => rmSync(tempDir, { recursive: true, force: true }));

function envFile(content: string): string {
  const file = path.join(tempDir, `${randomUUID()}.env`);
  writeFileSync(file, content);
  return file;
}

describe("parseArgs", () => {
  it("lowercases the email and reads .env.local by default", () => {
    expect(parseArgs(["Owner@Example.COM"])).toEqual({
      email: "owner@example.com",
      envFile: ".env.local",
    });
  });

  it("reads --env", () => {
    expect(
      parseArgs(["a@example.com", "--env", ".env.first-admin"]).envFile,
    ).toBe(".env.first-admin");
  });

  it.each([
    ["no email", []],
    ["an invalid email", ["not-an-email"]],
    ["two emails", ["a@example.com", "b@example.com"]],
    ["an unknown option", ["a@example.com", "--force"]],
  ])("rejects %s", (_what, argv) => {
    expect(() => parseArgs(argv)).toThrow();
  });
});

describe("createFirstAdmin when the promotion fails", () => {
  it("deletes the account it just created and throws", async () => {
    const deleteUser = vi.fn().mockResolvedValue({ error: null });
    const client = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
        update: () => ({
          eq: () => ({
            select: () => ({
              single: async () => ({ error: { message: "boom" } }),
            }),
          }),
        }),
      }),
      auth: {
        admin: {
          createUser: async () => ({
            data: { user: { id: "new-id" } },
            error: null,
          }),
          deleteUser,
        },
      },
    } as unknown as Parameters<typeof createFirstAdmin>[0];

    await expect(createFirstAdmin(client, "a@example.com")).rejects.toThrow(
      "boom",
    );
    expect(deleteUser).toHaveBeenCalledWith("new-id");
  });
});

describe("the command with a bad settings file", () => {
  it("names the missing variable, prints no value and exits with 1", () => {
    const file = envFile(
      "NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321\nOTHER=hidden-value\n",
    );
    const run = spawnSync(
      process.execPath,
      [script, "a@example.com", "--env", file],
      { encoding: "utf8" },
    );
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(run.stdout + run.stderr).not.toContain("hidden-value");
  });
});

// Database test: runs only when SUPABASE_DB_TESTS=1 (local Supabase).
describe.skipIf(process.env.SUPABASE_DB_TESTS !== "1")(
  "first admin on the local database (AC-4.4)",
  () => {
    const emails: string[] = [];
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

    it("works as a command and never prints the key", () => {
      const email = newEmail();
      const file = envFile(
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
