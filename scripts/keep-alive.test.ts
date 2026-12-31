// @vitest-environment node
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..");

const dev = {
  url: "https://dev-ref.example.test",
  key: "sb_publishable_test_dev",
};
const prod = {
  url: "https://prod-ref.example.test",
  key: "sb_publishable_test_prod",
};

const tempDirs: string[] = [];
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

// Agents can't push workflow files, so the new one waits in .ci-patch/ until the
// project owner moves it to .github/workflows/. The test reads it in either place.
function workflowText(): string {
  for (const folder of [".github/workflows", ".ci-patch"]) {
    const file = path.join(root, folder, "keep-alive.yml");
    if (existsSync(file)) return readFileSync(file, "utf8");
  }
  throw new Error("There is no keep-alive workflow yet");
}

/** The workflow without its comment lines. */
function workflowCode(): string {
  return workflowText()
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n");
}

/** The shell script of the workflow's only `run: |` step. */
function script(): string {
  const lines = workflowText().split("\n");
  const starts = lines.flatMap((line, index) =>
    /^\s*(- )?run: \|\s*$/.test(line) ? [index] : [],
  );
  expect(starts).toHaveLength(1);

  const body: string[] = [];
  let indent: number | undefined;
  for (const line of lines.slice(starts[0] + 1)) {
    if (line.trim() === "") {
      body.push("");
      continue;
    }
    const spaces = line.length - line.trimStart().length;
    indent ??= spaces;
    if (spaces < indent) break;
    body.push(line.slice(indent));
  }
  return body.join("\n");
}

// A stand-in for curl: it saves its arguments, then answers with the status,
// response and exit code set for the address. Like curl, it names the address
// when it fails without -s and prints the response without -o. A good read
// answers with the word "Query"; any other default response names the address.
const curlStandIn = `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.CURL_CALLS, JSON.stringify(args) + "\\n");
const address = args.find((arg) => arg.startsWith("http")) ?? "";
const answers = JSON.parse(process.env.CURL_ANSWERS);
const origin = Object.keys(answers).find((url) => address.startsWith(url + "/"));
const { status, body, exit = 0 } = answers[origin] ?? { status: "000", exit: 6 };
const silent = args.some((arg) => arg === "--silent" || /^-[a-zA-Z]*s/.test(arg));
if (exit !== 0 && !silent) process.stderr.write("curl: failed for " + address + "\\n");
if (!args.includes("-o") && !args.includes("--output")) {
  const good = '{"data": {"__typename": "Query"}}';
  const other = "response from " + address;
  process.stdout.write(body ?? (status === "200" ? good : other));
}
const format = args[args.indexOf("-w") + 1] ?? "";
process.stdout.write((format.startsWith("\\\\n") ? "\\n" : "") + status);
process.exit(exit);
`;

type Answer = { status: string; body?: string; exit?: number };
type Project = { url: string; key: string };

const ok: Answer = { status: "200" };

function run(
  projects: { dev?: Project; prod?: Project } = {},
  answers: { dev?: Answer; prod?: Answer } = {},
) {
  const devProject = projects.dev ?? dev;
  const prodProject = projects.prod ?? prod;
  const body = script();

  const dir = mkdtempSync(path.join(tmpdir(), "keep-alive-"));
  tempDirs.push(dir);
  const curl = path.join(dir, "curl");
  const file = path.join(dir, "step.sh");
  const calls = path.join(dir, "calls.jsonl");
  const summary = path.join(dir, "summary.md");
  writeFileSync(curl, curlStandIn);
  chmodSync(curl, 0o755);
  writeFileSync(file, body);
  writeFileSync(calls, "");
  writeFileSync(summary, "");

  const result = spawnSync("bash", ["-e", file], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${dir}${path.delimiter}${process.env.PATH}`,
      GITHUB_STEP_SUMMARY: summary,
      CURL_CALLS: calls,
      CURL_ANSWERS: JSON.stringify({
        [dev.url]: answers.dev ?? ok,
        [prod.url]: answers.prod ?? ok,
      }),
      DEV_URL: devProject.url,
      DEV_KEY: devProject.key,
      PROD_URL: prodProject.url,
      PROD_KEY: prodProject.key,
    },
  });

  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
    errors: result.stdout
      .split("\n")
      .filter((line) => line.startsWith("::error::")),
    summary: readFileSync(summary, "utf8"),
    calls: readFileSync(calls, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as string[]),
  };
}

function address(project: Project): string {
  return `${project.url}/rest/v1/rpc/graphql`;
}

function addresses(calls: string[][]): (string | undefined)[] {
  return calls.map((args) => args.find((arg) => arg.startsWith("http")));
}

describe("keep-alive workflow", () => {
  it("runs once a day on a schedule and can be started by hand", () => {
    const code = workflowCode();

    const crons = code.split("\n").filter((line) => /^\s*- cron:/.test(line));
    expect(crons).toHaveLength(1);
    expect(crons[0]).toMatch(/cron: "\d{1,2} \d{1,2} \* \* \*"\s*$/);
    expect(code).toMatch(/^ {2}schedule:\s*$/m);
    expect(code).toMatch(/^ {2}workflow_dispatch:\s*$/m);
  });

  it("makes one small read against SpeedSix-Dev and one against SpeedSix-Prod", () => {
    const result = run();

    expect(result.status).toBe(0);
    expect(addresses(result.calls)).toEqual([address(dev), address(prod)]);
    for (const [index, project] of [dev, prod].entries()) {
      const args = result.calls[index];
      expect(args).toContain(`apikey: ${project.key}`);
      const data = args[args.findIndex((arg) => /^(-d|--data)/.test(arg)) + 1];
      expect(JSON.parse(data)).toEqual({ query: "{ __typename }" });
    }
  });

  it("still reads SpeedSix-Prod when SpeedSix-Dev fails, then fails and names SpeedSix-Dev", () => {
    const result = run({}, { dev: { status: "540" } });

    expect(addresses(result.calls)).toEqual([address(dev), address(prod)]);
    expect(result.status).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("SpeedSix-Dev");
    expect(result.errors[0]).not.toContain("SpeedSix-Prod");
  });

  it("fails and names SpeedSix-Prod when it can't be reached", () => {
    const result = run({}, { prod: { status: "000", exit: 6 } });

    expect(addresses(result.calls)).toEqual([address(dev), address(prod)]);
    expect(result.status).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("SpeedSix-Prod");
    expect(result.errors[0]).not.toContain("SpeedSix-Dev");
  });

  it("fails when a read answers 200 with an error, without printing the response", () => {
    // What a project with pg_graphql turned off answers.
    const body = `{"errors": [{"message": "pg_graphql extension is not enabled. ${dev.url}"}]}`;
    const result = run({}, { dev: { status: "200", body } });

    expect(addresses(result.calls)).toEqual([address(dev), address(prod)]);
    expect(result.status).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("SpeedSix-Dev");
    expect(result.errors[0]).not.toContain("SpeedSix-Prod");
    const log = `${result.output}${result.summary}`;
    expect(log).not.toContain("pg_graphql extension");
    expect(log).not.toContain("example.test");
  });

  it("names the project whose secrets are missing and still reads the other one", () => {
    const result = run({ dev: { url: dev.url, key: "" } });

    expect(result.status).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("SpeedSix-Dev");
    expect(result.errors[0]).not.toContain("SpeedSix-Prod");
    expect(addresses(result.calls)).toEqual([address(prod)]);
  });

  it("uses only the four KEEPALIVE secrets and runs no other code", () => {
    const code = workflowCode();

    const secrets = [...code.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]);
    expect([...new Set(secrets)].sort()).toEqual([
      "KEEPALIVE_DEV_KEY",
      "KEEPALIVE_DEV_URL",
      "KEEPALIVE_PROD_KEY",
      "KEEPALIVE_PROD_URL",
    ]);
    // Each project gets its own address and key.
    for (const name of ["DEV_URL", "DEV_KEY", "PROD_URL", "PROD_KEY"]) {
      expect(code).toMatch(
        new RegExp(
          `^\\s+${name}: \\$\\{\\{ secrets\\.KEEPALIVE_${name} \\}\\}\\s*$`,
          "m",
        ),
      );
    }
    expect(code).toMatch(/^permissions: \{\}\s*$/m);
    expect(code).not.toMatch(/^\s*(- )?uses:/m);
  });

  it("refuses a key that isn't a publishable key without sending it", () => {
    const result = run({ dev: { url: dev.url, key: "sb_secret_test_dev" } });

    expect(result.status).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("SpeedSix-Dev");
    expect(addresses(result.calls)).toEqual([address(prod)]);
    expect(result.calls.flat().join(" ")).not.toContain("sb_secret_");
  });

  it("prints no address and no key, whether the reads work or fail", () => {
    const good = run();
    const bad = run(
      {},
      { dev: { status: "401" }, prod: { status: "000", exit: 6 } },
    );

    expect(good.status).toBe(0);
    expect(bad.status).toBe(1);
    for (const result of [good, bad]) {
      expect(result.calls).toHaveLength(2);
      const log = `${result.output}${result.summary}`;
      expect(log).toContain("SpeedSix-Dev");
      expect(log).toContain("SpeedSix-Prod");
      for (const value of [dev.url, dev.key, prod.url, prod.key]) {
        expect(log).not.toContain(value);
      }
      expect(log).not.toContain("example.test");
    }
  });
});

describe("spec 001", () => {
  it("US-7 in spec 001 covers both Supabase projects", () => {
    const lines = readFileSync(
      path.join(root, "docs/specs/001-foundation.md"),
      "utf8",
    ).split("\n");
    const line = (start: string) =>
      lines.find((text) => text.startsWith(start)) ?? "";

    for (const start of ["- **AC-7.2**", "- Workflows:"]) {
      expect(line(start)).toContain("SpeedSix-Dev");
      expect(line(start)).toContain("SpeedSix-Prod");
    }
    expect(line("- **AC-7.3**")).toContain("each project");
    expect(line("| F7 |")).toContain("both Supabase projects");
    expect(line("- F7 ")).toContain("both Supabase projects");
  });
});
