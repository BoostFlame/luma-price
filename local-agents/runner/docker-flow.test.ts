// @vitest-environment node
// The whole path of a ticket in real containers, on this repository's own code: plan, failing
// tests, code, the five checks with a real database, push and draft PR. Only Claude and GitHub
// are stand-ins, so it costs nothing. Needs Docker: runs only with LUMA_DOCKER_TESTS=1.
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { TestDatabase } from "./database.ts";
import { DockerSandbox } from "./sandbox.ts";
import { built, plan, World } from "./testing/world.ts";

const root = path.resolve(import.meta.dirname, "../..");
const tests = {
  "src/lib/sum.test.ts":
    'import { expect, it } from "vitest";\n\nimport { sum } from "./sum";\n\nit("adds", () => expect(sum(1, 2)).toBe(3));\n',
  "e2e/sum.spec.ts":
    'import { expect, test } from "@playwright/test";\n\ntest("serves the sum file", async ({ request }) => {\n  expect((await request.get("/sum.txt")).status()).toBe(200);\n});\n',
};
const code = {
  "src/lib/sum.ts": "export const sum = (a: number, b: number) => a + b;\n",
  "public/sum.txt": "3\n",
};
const planned = [
  {
    criterion: "AC-1",
    file: "src/lib/sum.test.ts",
    type: "unit",
    test: "adds",
  },
  {
    criterion: "AC-2",
    file: "e2e/sum.spec.ts",
    type: "e2e",
    test: "serves the sum file",
  },
];
const turns = {
  architect: {
    answer: plan({
      tests: planned.map((t) => ({
        ...t,
        expected_today: "fail",
        why_today: "It doesn't exist",
      })),
      files: Object.keys(code).map((file) => ({
        path: file,
        action: "add",
        change: "New",
      })),
    }),
  },
  tests: {
    write: tests,
    answer: {
      status: "done",
      blocked_reason: null,
      tests: planned.map((t) => ({
        criterion: t.criterion,
        file: t.file,
        name: t.test,
        expected_today: "fail",
        expected_failure: "Missing",
      })),
      by_screenshot: [],
      summary: "Written",
    },
  },
  build: { write: code, commit: "feat(#7): add sum", answer: built() },
};
// Picks its turn from what it finds, because every container starts fresh.
const claude = `#!/usr/bin/env node
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
fs.readFileSync(0);
const turns = ${JSON.stringify(turns)};
const turn = process.argv.includes("Read,Glob,Grep,Bash") ? turns.architect : fs.existsSync("e2e/sum.spec.ts") ? turns.build : turns.tests;
for (const [name, text] of Object.entries(turn.write ?? {})) {
  fs.mkdirSync(require("node:path").dirname(name), { recursive: true });
  fs.writeFileSync(name, text);
}
if (turn.commit) {
  execFileSync("git", ["add", "src", "e2e", "public"]);
  execFileSync("git", ["commit", "-q", "-m", turn.commit]);
}
console.log(JSON.stringify({ type: "result", is_error: false, structured_output: turn.answer }));
`;

describe.skipIf(process.env.LUMA_DOCKER_TESTS !== "1")(
  "a ticket in real containers",
  { timeout: 900_000 },
  () => {
    it("goes from ready to a draft PR", async () => {
      const dir = mkdtempSync(path.join(homedir(), ".luma-flow-"));
      const origin = path.join(dir, "origin.git");
      execFileSync("git", ["init", "-q", "--bare", origin]);
      execFileSync("git", [
        "-C",
        root,
        "push",
        "-q",
        origin,
        "HEAD:refs/heads/master",
      ]);
      const context = path.join(dir, "container");
      cpSync(path.join(import.meta.dirname, "container"), context, {
        recursive: true,
      });
      writeFileSync(path.join(context, "claude"), claude, { mode: 0o755 });
      appendFileSync(
        path.join(context, "Dockerfile"),
        "\nCOPY claude /opt/stand-in/claude\nENV PATH=/opt/stand-in:$PATH\n",
      );
      let box: DockerSandbox | undefined;
      const world = new World({
        origin,
        sandbox: (repo, home) =>
          (box = new DockerSandbox(
            repo,
            new TestDatabase(root, home),
            context,
            "made-up",
          )),
      });
      try {
        await box?.prepare();
        world.addIssue(7, { body: "- [ ] AC-1 It adds\n- [ ] AC-2 It serves" });
        await world.run();
        expect(world.store.ticket(7)?.step, world.store.ticket(7)?.note).toBe(
          "pr_open",
        );
        expect(world.store.ticket(7)?.tries).toBe(0);
        expect(world.gh().prs).toMatchObject([
          { draft: true, head: "feature/7-add-sum-helper" },
        ]);
        expect(await world.remote("feature/7-add-sum-helper")).toBe(
          world.store.ticket(7)?.data.head,
        );
      } finally {
        await box?.shutDown();
        world.remove();
        rmSync(dir, { recursive: true, force: true });
      }
    });
  },
);
