// @vitest-environment node
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it, vi } from "vitest";

import { createFirstAdmin, parseArgs } from "./first-admin.mjs";

const script = path.resolve(__dirname, "first-admin.mjs");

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

describe("createFirstAdmin when the login email has changed", () => {
  it("promotes nobody and throws", async () => {
    const update = vi.fn();
    const createUser = vi.fn();
    const client = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { id: "old-id" }, error: null }),
          }),
        }),
        update,
      }),
      auth: {
        admin: {
          getUserById: async () => ({
            data: { user: { id: "old-id", email: "new@example.com" } },
            error: null,
          }),
          createUser,
        },
      },
    } as unknown as Parameters<typeof createFirstAdmin>[0];

    await expect(createFirstAdmin(client, "old@example.com")).rejects.toThrow(
      "Nothing was changed",
    );
    expect(update).not.toHaveBeenCalled();
    expect(createUser).not.toHaveBeenCalled();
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
