// @vitest-environment node
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

// The sample products are for the local database, CI and, loaded by hand,
// SpeedSix-Dev (spec 002, AC-1.8). The sample accounts and production never.
const root = path.resolve(__dirname, "../../..");
const script = path.join(root, "scripts/sample-data.mjs");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

const SAMPLE_ID_PREFIX = "aaaaaaaa-0000-4000-8000-";

describe("sample data", () => {
  it("the sample data script prints only one insert into categories and one into products, and no account", () => {
    const result = spawnSync(process.execPath, [script], { encoding: "utf8" });
    expect(result.status, result.stderr).toBe(0);

    const statements = result.stdout
      .split("\n")
      .filter((line) => !line.trim().startsWith("--"))
      .join("\n")
      .split(";")
      .map((statement) => statement.trim())
      .filter(Boolean);
    expect(statements).toHaveLength(2);
    expect(statements[0]).toMatch(/^insert into public\.categories\b/);
    expect(statements[1]).toMatch(/^insert into public\.products\b/);

    // Comments included: nothing about accounts may be pasted anywhere.
    expect(result.stdout).not.toMatch(
      /auth\.|profiles|crypt|password|tienda|@/i,
    );
    for (let number = 1; number <= 25; number++) {
      const id = `${SAMPLE_ID_PREFIX}${String(number).padStart(12, "0")}`;
      expect(result.stdout.split(id), id).toHaveLength(2);
    }
  });

  it("the sample data script refuses a seed file whose start or end mark is missing, repeated or out of order", async () => {
    // A computed path, so a missing script fails only the tests that need it.
    const { sampleData } = (await import(
      /* @vite-ignore */ pathToFileURL(script).href
    )) as { sampleData: (seed: string) => string };

    const start = "-- sample-data:start";
    const end = "-- sample-data:end";
    const seed = (...lines: string[]) => lines.join("\n");
    const broken = {
      "no start mark": seed("select 1;", end),
      "no end mark": seed(start, "select 1;"),
      "two start marks": seed(start, start, "select 1;", end),
      "two end marks": seed(start, "select 1;", end, end),
      "the end before the start": seed(end, "select 1;", start),
    };

    for (const [what, text] of Object.entries(broken)) {
      expect(() => sampleData(text), what).toThrow(/sample-data:/);
    }
  });

  it("the Deploy workflow applies migrations and never loads seed.sql or the sample data script", () => {
    const deploy = read(".github/workflows/deploy.yml");
    expect(deploy).toContain("supabase db push");
    for (const word of [
      "--include-seed",
      "seed.sql",
      "sample-data",
      "db reset",
    ]) {
      expect(deploy).not.toContain(word);
    }

    const migrations = readdirSync(
      path.join(root, "supabase/migrations"),
    ).filter((file) => file.endsWith(".sql"));
    expect(migrations.length).toBeGreaterThan(0);
    for (const file of migrations) {
      expect(read(`supabase/migrations/${file}`), file).not.toContain(
        SAMPLE_ID_PREFIX,
      );
    }

    // The published build uses these two.
    for (const file of ["package.json", "vercel.json"]) {
      expect(read(file), file).not.toContain("seed.sql");
      expect(read(file), file).not.toContain("sample-data");
    }
  });
});
