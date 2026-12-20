// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// AC-2.3: browser code and server code each use their own Supabase client, and
// the service-role key can't reach the browser. These checks read the source;
// `pnpm check:bundle` checks the built files after `pnpm build`.

const root = path.resolve(__dirname, "../../..");
const srcDir = path.join(root, "src");
const SERVICE_KEY_NAME = "SUPABASE_SERVICE_ROLE_KEY";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx|js|jsx|mjs)$/.test(name) ? [full] : [];
  });
}

const isTest = (file: string) => /\.test\.(ts|tsx)$/.test(file);
const rel = (file: string) =>
  path.relative(root, file).split(path.sep).join("/");
const appFiles = sourceFiles(srcDir).filter((file) => !isTest(file));

function isClientModule(code: string): boolean {
  // The directive must come before any code; comments and blank lines may precede it.
  const withoutComments = code
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  return /^\s*["']use client["']/.test(withoutComments);
}

const SERVER_CLIENT_IMPORT =
  /from\s+["'](?:@\/lib\/supabase\/|(?:\.{1,2}\/)+(?:lib\/)?(?:supabase\/)?)(admin|server)["']/;

function importsServerClient(code: string): boolean {
  return SERVER_CLIENT_IMPORT.test(code);
}

describe("boundary helpers", () => {
  it("spots a client module", () => {
    expect(isClientModule('"use client";\nexport {}')).toBe(true);
    expect(isClientModule("// note\n'use client'\n")).toBe(true);
    expect(isClientModule('import x from "y";\n"use client";')).toBe(false);
  });

  it("spots an import of the admin or server client", () => {
    expect(
      importsServerClient('import { a } from "@/lib/supabase/admin";'),
    ).toBe(true);
    expect(
      importsServerClient('import { a } from "@/lib/supabase/server";'),
    ).toBe(true);
    expect(importsServerClient('import { a } from "./admin";')).toBe(true);
    expect(importsServerClient('import { a } from "../supabase/server";')).toBe(
      true,
    );
    expect(
      importsServerClient('import { a } from "@/lib/supabase/client";'),
    ).toBe(false);
  });
});

describe("Supabase client boundaries", () => {
  it("finds the source files", () => {
    expect(appFiles.length).toBeGreaterThan(0);
  });

  it("no browser module imports the admin or server client", () => {
    const offenders = appFiles
      .filter((file) => {
        const code = readFileSync(file, "utf8");
        return isClientModule(code) && importsServerClient(code);
      })
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it.each(["admin.ts", "server.ts"])(
    '%s starts with import "server-only"',
    (name) => {
      const code = readFileSync(path.join(__dirname, name), "utf8");
      expect(code.trimStart().startsWith('import "server-only";')).toBe(true);
    },
  );

  it("the browser client uses only public values", () => {
    const code = readFileSync(path.join(__dirname, "client.ts"), "utf8");
    expect(code).not.toContain(SERVICE_KEY_NAME);
    expect(code).not.toContain("getServerEnv");
    expect(code).not.toContain("server-only");
    expect(importsServerClient(code)).toBe(false);
  });

  it(`only env.ts and admin.ts read ${SERVICE_KEY_NAME}`, () => {
    const readers = appFiles
      .filter((file) => readFileSync(file, "utf8").includes(SERVICE_KEY_NAME))
      .map(rel)
      .sort();
    expect(readers).toEqual(["src/lib/env.ts", "src/lib/supabase/admin.ts"]);
    // admin.ts reads it through getServerEnv(), never from process.env directly.
    const admin = readFileSync(path.join(__dirname, "admin.ts"), "utf8");
    expect(admin).toContain("getServerEnv");
    expect(admin).not.toContain("process.env");
  });

  it("no public variable name contains the service-role key", () => {
    const files = [...appFiles, path.join(root, ".env.example")];
    const offenders = files
      .filter((file) =>
        /NEXT_PUBLIC_\w*SERVICE_ROLE/.test(readFileSync(file, "utf8")),
      )
      .map(rel);
    expect(offenders).toEqual([]);
  });
});
