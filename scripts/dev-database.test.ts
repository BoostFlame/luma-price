// @vitest-environment node
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..");
const script = path.join(root, "scripts/dev-database.mjs");
const workflow = readFileSync(
  path.join(root, ".github/workflows/dev-database.yml"),
  "utf8",
);

const PROD = "lipxxgldxfwnnvfvpfbp";
const DEV = "devdevdevdevdevdevde";
const PASSWORD = "Made-up-test-value";
const connection = (ref: string) =>
  `postgresql://postgres.${ref}:${PASSWORD}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`;
const address = (ref: string) => `https://${ref}.supabase.co`;

const settings = {
  SUPABASE_DEV_DB_URL: connection(DEV),
  KEEPALIVE_DEV_URL: address(DEV),
  KEEPALIVE_PROD_URL: address(PROD),
};

const tempDirs: string[] = [];
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

// Stand-ins for psql and the Supabase CLI: they save what they were asked and
// answer like a database in the state the test describes.
const standIn = (name: string) => `#!${process.execPath}
const fs = require("node:fs");
const input = ${name === "psql"} ? fs.readFileSync(0, "utf8") : "";
const args = process.argv.slice(2);
fs.appendFileSync(process.env.CALLS, JSON.stringify({ name: "${name}", args, input }) + "\\n");
const db = JSON.parse(process.env.DATABASE);
if (args[1] === db.fails) process.exit(1);
if (input.includes("is not null")) console.log(db.history ? "t" : "f");
else if (input.startsWith("select version")) console.log(db.history.join("\\n"));
else if (input.includes("num_nonnulls")) console.log(db.found.join("\\n"));
`;

type Database = { history?: string[]; found?: string[]; fails?: string };
type Call = { name: string; args: string[]; input: string };

function run(env: Partial<typeof settings> = {}, database: Database = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "dev-database-"));
  tempDirs.push(dir);
  for (const name of ["psql", "supabase"]) {
    writeFileSync(path.join(dir, name), standIn(name));
    chmodSync(path.join(dir, name), 0o755);
  }
  const calls = path.join(dir, "calls.jsonl");
  const result = spawnSync(process.execPath, [script], {
    encoding: "utf8",
    env: {
      ...process.env,
      ...settings,
      ...env,
      PATH: `${dir}${path.delimiter}${process.env.PATH}`,
      CALLS: calls,
      DATABASE: JSON.stringify({ found: [], ...database }),
    },
  });
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
    calls: existsSync(calls)
      ? readFileSync(calls, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line) as Call)
      : [],
  };
}

const cliCalls = (calls: Call[]) =>
  calls
    .filter((call) => call.name === "supabase")
    .map((call) => call.args.slice(0, 2).join(" "));

describe("dev database script: only SpeedSix-Dev", () => {
  const refused: [string, Partial<typeof settings>][] = [
    ["no connection string", { SUPABASE_DEV_DB_URL: "" }],
    [
      "production's connection string",
      { SUPABASE_DEV_DB_URL: connection(PROD) },
    ],
    [
      "production everywhere",
      {
        SUPABASE_DEV_DB_URL: connection(PROD),
        KEEPALIVE_DEV_URL: address(PROD),
      },
    ],
    [
      "production, with the two addresses swapped",
      {
        SUPABASE_DEV_DB_URL: connection(PROD),
        KEEPALIVE_DEV_URL: address(PROD),
        KEEPALIVE_PROD_URL: address(DEV),
      },
    ],
    ["an unknown project", { SUPABASE_DEV_DB_URL: connection("x".repeat(20)) }],
    ["no dev address to compare with", { KEEPALIVE_DEV_URL: "" }],
    ["no production address to compare with", { KEEPALIVE_PROD_URL: "" }],
    [
      "options that could send it to another server",
      { SUPABASE_DEV_DB_URL: `${connection(DEV)}?host=example.test` },
    ],
    [
      "production hidden behind an @ in the password",
      {
        SUPABASE_DEV_DB_URL: `postgresql://postgres.${DEV}:a@postgres.${PROD}:b@aws-1-us-west-2.pooler.supabase.com:5432/postgres`,
      },
    ],
    [
      "the password still to fill in",
      {
        SUPABASE_DEV_DB_URL: connection(DEV).replace(
          PASSWORD,
          "[YOUR-PASSWORD]",
        ),
      },
    ],
    [
      "the transaction pooler",
      { SUPABASE_DEV_DB_URL: connection(DEV).replace(":5432", ":6543") },
    ],
  ];

  it.each(refused)("refuses %s before connecting", (_what, env) => {
    const result = run(env);

    expect(result.status).toBe(1);
    expect(result.calls).toEqual([]);
    expect(result.output).toContain("::error::");
    expect(result.output).not.toContain(PASSWORD);
    expect(result.output).not.toContain("pooler.supabase.com");
  });

  it("sends every command to the dev database and prints no connection string", () => {
    const result = run();

    expect(result.status, result.output).toBe(0);
    expect(result.calls.length).toBeGreaterThan(0);
    for (const { args } of result.calls) {
      const text = args.join(" ");
      expect(text).toContain(connection(DEV));
      expect(text).not.toContain(PROD);
    }
    expect(result.output).toContain(`::add-mask::${PASSWORD}`);
    expect(result.output.replace(`::add-mask::${PASSWORD}`, "")).not.toContain(
      PASSWORD,
    );
  });
});

describe("dev database script: what it applies", () => {
  it("records the migrations pasted by hand, then applies the rest", () => {
    const result = run(
      {},
      { found: ["20261222120000|4|4", "20270101130000|0|2"] },
    );

    expect(result.status, result.output).toBe(0);
    expect(cliCalls(result.calls)).toEqual(["migration repair", "db push"]);
    const repair = result.calls.find((call) => call.args[1] === "repair");
    expect(repair?.args).toContain("20261222120000");
    expect(repair?.args).not.toContain("20270101130000");
  });

  it("records nothing twice", () => {
    const result = run(
      {},
      { history: ["20261222120000"], found: ["20261222120000|4|4"] },
    );

    expect(result.status, result.output).toBe(0);
    expect(cliCalls(result.calls)).toEqual(["db push"]);
  });

  it("stops before changing anything when a migration is only partly there", () => {
    const result = run({}, { found: ["20270101120000|2|5"] });

    expect(result.status).toBe(1);
    expect(result.output).toContain("20270101120000");
    expect(cliCalls(result.calls)).toEqual([]);
    expect(result.calls.some((call) => /insert/i.test(call.input))).toBe(false);
  });

  it("loads the sample products last, and never an account or seed.sql", () => {
    const { calls } = run();

    const last = calls.at(-1);
    expect(last?.name).toBe("psql");
    expect(last?.input).toContain("insert into public.products");
    for (const call of calls) {
      expect(call.input).not.toMatch(/auth\.users|crypt|tienda123/);
      expect(call.args.join(" ")).not.toMatch(/seed|include|reset/);
    }
  });

  it("loads no samples when a migration fails", () => {
    const result = run({}, { fails: "push" });

    expect(result.status).toBe(1);
    expect(result.calls.at(-1)?.args[1]).toBe("push");
  });

  it("looks only for migrations that exist", async () => {
    const { PASTED_SQL } = await import("./dev-database.mjs");
    const files = readdirSync(path.join(root, "supabase/migrations"));
    const versions = [...PASTED_SQL.matchAll(/select '(\d{14})'/g)].map(
      (match) => match[1],
    );

    expect(versions).toHaveLength(5);
    for (const version of versions) {
      expect(files.some((file) => file.startsWith(`${version}_`))).toBe(true);
    }
  });
});

describe("dev database workflow", () => {
  const code = workflow
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n");

  it("runs after every merge to master or by hand, never on a pull request", () => {
    expect(code).toMatch(
      /^on:\n {2}push:\n {4}branches: \[master\]\n {2}workflow_dispatch:\n\npermissions:\n {2}contents: read$/m,
    );
    expect(code).toContain("if: ${{ github.ref == 'refs/heads/master' }}");
  });

  it("never gets a production password or key", () => {
    const secrets = [...code.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]);
    expect(secrets.sort()).toEqual([
      "KEEPALIVE_DEV_URL",
      "KEEPALIVE_PROD_URL",
      "SUPABASE_DEV_DB_URL",
    ]);
  });

  it("runs only code that needs the project owner's approval to change", () => {
    const commands = [...code.matchAll(/^\s*(?:- )?run: (.*)$/gm)].map(
      (m) => m[1],
    );
    expect(commands).toEqual(["node scripts/dev-database.mjs"]);
    expect(code).not.toMatch(/uses: \.\//);

    const approved = readFileSync(
      path.join(root, ".github/human-review-paths.txt"),
      "utf8",
    ).split("\n");
    for (const file of [
      "scripts/dev-database.mjs",
      "scripts/sample-data.mjs",
      "supabase/migrations/",
      "supabase/seed.sql",
    ]) {
      expect(approved).toContain(file);
    }
  });
});
