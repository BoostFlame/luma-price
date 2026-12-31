// @vitest-environment node
// Where agents put temporary files (#118): they may stay in a zz-tmp folder, and nowhere else.
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { claudeArgs, WRITERS } from "./claude.ts";

const root = path.resolve(import.meta.dirname, "../..");
const VERIFY = path.join(
  root,
  ".claude/skills/branch-and-commit/scripts/verify-commits.sh",
);
const EXPORT = path.join(import.meta.dirname, "container/export.sh");
const SPEC = "e2e/zz-tmp/look.spec.ts";
const PAGE = "src/app/designs/zz-tmp/[lang]/page.tsx";

let dir: string;
let work: string;

const git = (...args: string[]) =>
  execFileSync("git", ["-C", work, ...args], {
    stdio: ["ignore", "pipe", "ignore"],
  })
    .toString()
    .trim();
function write(name: string, text = "temporary\n") {
  const file = path.join(work, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}
/** Runs the commit check with a stand-in pnpm that fails when it sees a temporary file. */
function verify(pnpm = "exit 0") {
  const bin = path.join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    path.join(bin, "pnpm"),
    `#!/bin/sh\nif [ -e e2e/zz-tmp ] || [ -e src/app/designs/zz-tmp ]; then exit 1; fi\n${pnpm}\n`,
    { mode: 0o755 },
  );
  const run = spawnSync("bash", [VERIFY, "7"], {
    cwd: work,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
  });
  return { code: run.status, text: `${run.stdout}${run.stderr}` };
}
/** The files the runner takes out of the workspace after a run. */
function exported(): string[] {
  const bundle = path.join(dir, "files.bundle");
  writeFileSync(
    bundle,
    execFileSync("sh", [EXPORT, "files"], {
      env: { ...process.env, WORKSPACE: work },
      stdio: ["ignore", "pipe", "ignore"],
    }),
  );
  git("fetch", "-q", bundle, "+refs/luma/export:refs/luma/export");
  return git("ls-tree", "-r", "--name-only", "refs/luma/export").split("\n");
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "luma-temporary-"));
  work = path.join(dir, "work");
  mkdirSync(work);
  git("init", "-q", "-b", "feature/7-sum");
  git("config", "user.name", "t");
  git("config", "user.email", "t@t.invalid");
  copyFileSync(path.join(root, ".gitignore"), path.join(work, ".gitignore"));
  git("add", ".gitignore");
  git("commit", "-q", "-m", "start");
  git("update-ref", "refs/remotes/origin/master", "HEAD");
  write("src/sum.ts", "export const sum = 3;\n");
  git("add", "src/sum.ts");
  git("commit", "-q", "-m", "feat(#7): add sum");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("temporary files in a zz-tmp folder", () => {
  it("pass the commit check, stay out of its builds and are still there after it", () => {
    write(SPEC);
    write(PAGE);

    const { code, text } = verify();

    expect(text).toContain("OK: every commit follows the rules and builds.");
    expect(code).toBe(0);
    for (const file of [SPEC, PAGE])
      expect(readFileSync(path.join(work, file), "utf8")).toBe("temporary\n");
  });

  it("are put back when a commit doesn't build", () => {
    write(SPEC);

    const { code, text } = verify("exit 1");

    expect(text).toContain("doesn't build on its own");
    expect(code).toBe(1);
    expect(existsSync(path.join(work, SPEC))).toBe(true);
    expect(git("rev-parse", "--abbrev-ref", "HEAD")).toBe("feature/7-sum");
  });

  it("never reach the files the runner takes from the workspace", () => {
    write(SPEC);
    write(PAGE);

    expect(exported()).toEqual([".gitignore", "src/sum.ts"]);
  });
});

it.each(["e2e/tmp-screens.spec.ts", "src/lib/preview.ts"])(
  "a leftover file anywhere else is still refused: %s",
  (file) => {
    write(file);

    const { code, text } = verify();

    expect(code).toBe(1);
    expect(text).toContain("FAIL: uncommitted changes");
    expect(text).toContain("e2e/zz-tmp/");
    expect(exported()).toContain(file);
  },
);

it("no agent may delete files freely", () => {
  for (const kind of WRITERS) {
    const args = claudeArgs(kind, "{}");
    const allowed = args[args.indexOf("--allowedTools") + 1].split(",");
    expect(allowed).not.toContain("Bash");
    expect(
      allowed.filter((t) => /^Bash\((rm|git clean|find)\b/.test(t)),
    ).toEqual([]);
    for (const tool of allowed.filter((t) => t.startsWith("Bash(git rm")))
      expect(tool).toMatch(/designs\/:\*\)$/);
  }
});

it("the agents' shared rules name the folders", () => {
  const rules = readFileSync(
    path.join(root, "local-agents/shell-rules.md"),
    "utf8",
  );
  expect(rules).toContain("`e2e/zz-tmp/`");
  expect(rules).toContain("`src/app/designs/zz-tmp/`");
});
