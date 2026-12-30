// @vitest-environment node
// The whole path of a ticket in real containers, on this repository's own code: design, plan, failing
// tests, code, the five checks with a real database, the scanners, the reviews, a fix, QA in the real
// browser, and the merge. Only Claude and GitHub
// are stand-ins, so it costs nothing. Needs Docker: runs only with LUMA_DOCKER_TESTS=1.
import { execFileSync, spawn } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

// Its own containers and ports, so it can run while the project owner's runner is on.
vi.hoisted(() => {
  process.env.LUMA_DOCKER_NAME = "luma-flow";
});

import { PROJECT, TestDatabase } from "./database.ts";
import { DockerSandbox, NET } from "./sandbox.ts";
import { exec } from "./exec.ts";
import {
  built,
  designs,
  finding,
  fixes,
  plan,
  World,
} from "./testing/world.ts";

const root = path.resolve(import.meta.dirname, "../..");
const tests = {
  "src/lib/sum.test.ts":
    'import { expect, it } from "vitest";\n\nimport { sum } from "./sum";\n\nit("adds", () => expect(sum(1, 2)).toBe(3));\n',
  "e2e/sum.spec.ts":
    'import { expect, test } from "@playwright/test";\n\ntest("serves the sum file", async ({ request }) => {\n  expect((await request.get("/designs/sum.txt")).status()).toBe(200);\n});\n',
};
const code = {
  "src/lib/sum.ts": "export const sum = (a: number, b: number) => a + b;\n",
  // Under designs/, which people see without signing in.
  "public/designs/sum.txt": "3\n",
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
  build: {
    write: code,
    commits: [
      ["feat(#7): add sum", [...Object.keys(code), ...Object.keys(tests)]],
    ],
    answer: built(),
  },
};
const script = {
  turns: [],
  always: turns,
  rounds: {
    designer: { 1: designs() },
    "code-review": {
      1: { answer: { verdict: "changes", findings: [finding()] } },
    },
    fix: { 2: fixes(2) },
    qa: {
      2: {
        answer: {
          results: planned.map((t) => ({
            criterion: t.criterion,
            status: "pass",
            note: "{probe}",
            screenshot: "home.png",
          })),
        },
      },
    },
  },
};
/** Runs before the stand-in QA answers: uses the real browser tools and tries what must be closed. */
const probe = `
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const { command, args } = JSON.parse(fs.readFileSync("/opt/luma/browser.json", "utf8")).mcpServers.playwright;
const tools = spawn(command, args, { stdio: ["pipe", "pipe", "ignore"] });
const waiting = new Map();
let text = "";
tools.stdout.on("data", (d) => {
  text += d;
  for (let end = text.indexOf("\\n"); end >= 0; end = text.indexOf("\\n")) {
    const message = JSON.parse(text.slice(0, end));
    text = text.slice(end + 1);
    waiting.get(message.id)?.(message.result);
  }
});
let id = 0;
const ask = (method, params) => new Promise((done) => {
  waiting.set(++id, done);
  tools.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\\n");
});
const open = (host, port) => new Promise((done) => {
  const socket = net.connect({ host, port, timeout: 4000 });
  const end = (ok) => { socket.destroy(); done(ok); };
  socket.on("connect", () => end(true)).on("error", () => end(false)).on("timeout", () => end(false));
});
(async () => {
  await ask("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  tools.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\\n");
  await ask("tools/call", { name: "browser_navigate", arguments: { url: "http://localhost:3000/en" } });
  // The sign-in page shows an empty card first.
  await ask("tools/call", { name: "browser_wait_for", arguments: { text: "Continue with Google" } });
  const page = JSON.stringify(await ask("tools/call", { name: "browser_snapshot", arguments: {} }));
  await ask("tools/call", { name: "browser_take_screenshot", arguments: { filename: "home.png", type: "png" } });
  let readOnly = false;
  try { fs.writeFileSync("/workspace/x", "x"); } catch { readOnly = true; }
  const closed = [];
  for (const [name, host, port] of [["database", "DATABASE", 5432], ["website", "example.com", 443], ["mac", "host.docker.internal", 54321]])
    if (!(await open(host, port))) closed.push(name);
  const app = await open("localhost", 3000);
  const answers = async (url) => { try { return (await fetch(url)).ok ? "answers" : "refuses"; } catch { return "is closed"; } };
  const login = await answers("http://127.0.0.1:54321/auth/v1/health?apikey=x");
  const inbox = await answers("http://127.0.0.1:54324/api/v1/messages");
  console.log(["app", app ? "open" : "closed", "page", /Continue with Google/.test(page) ? "shows its text" : "unknown", "login", login, "inbox", inbox, "workspace", readOnly ? "read only" : "writable", "closed", ...closed].join(" "));
  process.exit(0);
})();
`;
const standIn = `#!/bin/sh
cp /opt/stand-in/script.json /tmp/script.json
export FAKE_CLAUDE=/tmp/script.json INPUT=/input
case "$*" in *luma/browser.json*) PROBE=$(timeout 90 node /opt/stand-in/probe.cjs || echo "the probe failed"); export PROBE ;; esac
exec node /opt/stand-in/fake-claude.mjs "$@"
`;

describe.skipIf(process.env.LUMA_DOCKER_TESTS !== "1")(
  "a ticket in real containers",
  // It takes about 25 minutes on a MacBook.
  { timeout: 2_700_000 },
  () => {
    it("goes from ready to merged, with a finding, a fix and a master that moved", async () => {
      // As the runner does: when the Mac sleeps, the checks inside run out of time.
      spawn("caffeinate", ["-i", "-w", String(process.pid)], {
        stdio: "ignore",
      }).on("error", () => {});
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
      const folder = path.join(context, "stand-in");
      mkdirSync(folder);
      writeFileSync(path.join(folder, "claude"), standIn, { mode: 0o755 });
      writeFileSync(path.join(folder, "script.json"), JSON.stringify(script));
      writeFileSync(
        path.join(folder, "probe.cjs"),
        probe.replace("DATABASE", `supabase_db_${PROJECT}`),
      );
      cpSync(
        path.join(import.meta.dirname, "testing/fake-claude.mjs"),
        path.join(folder, "fake-claude.mjs"),
      );
      appendFileSync(
        path.join(context, "Dockerfile"),
        "\nCOPY stand-in /opt/stand-in\nENV PATH=/opt/stand-in:$PATH\n",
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
      const ticket = () => world.store.ticket(7);
      try {
        await box?.prepare();
        world.addIssue(7, {
          body: "- [ ] AC-1 It adds\n- [ ] AC-2 It serves",
          labels: ["feature", "risk:low", "needs-human-review", "design"],
        });
        await world.run();
        expect(ticket()?.step, ticket()?.note).toBe("design_approval");
        const design = world.store.latestDesign(7);
        expect(await world.remote("feature/7-add-sum-helper")).toBe(
          design?.commit,
        );
        world.command("approve-design", 7, { version: 1 });
        await world.run();
        await world.run();
        expect(ticket()?.step, ticket()?.note).toBe("merge_approval");
        expect(ticket()?.data.base).toBe(design?.commit);
        expect(ticket()?.data.round).toBe(2);
        expect(world.threads().map((t) => t.resolved)).toEqual([true]);
        expect(ticket()?.data.looked).toEqual({
          "code-review": ticket()?.data.head,
          security: ticket()?.data.head,
          qa: ticket()?.data.head,
        });

        // The scanners really ran, on the design and on both commits.
        const scans = readdirSync(path.join(world.home, "scans"));
        expect(scans).toHaveLength(3);
        for (const scan of scans) {
          const { "status.txt": ran } = JSON.parse(
            readFileSync(path.join(world.home, "scans", scan), "utf8"),
          ) as Record<string, string>;
          expect(ran).toMatch(
            /gitleaks: ran[\s\S]*semgrep: ran[\s\S]*pnpm audit: ran/,
          );
        }
        // QA used the built app in the browser, and only that.
        expect(world.posts(101).find((p) => p.startsWith("## QA"))).toContain(
          "app open page shows its text login answers inbox answers workspace read only closed database website mac",
        );
        const screen = readdirSync(path.join(world.home, "runs"), {
          recursive: true,
          encoding: "utf8",
        }).find((f) => f.endsWith("screens/home.png"));
        expect(
          statSync(path.join(world.home, "runs", screen ?? "missing")).size,
        ).toBeGreaterThan(5_000);

        world.pushTo("master", { "docs/moved.md": "# Moved\n" });
        const approved = ticket()?.data.head;
        world.command("merge", 7, { commit: approved });
        await world.run();
        // Master is in the branch now, everything ran again, and the owner is asked again.
        expect(ticket()?.step, ticket()?.note).toBe("merge_approval");
        const { head } = ticket()!.data;
        expect(await world.remote(`${head}^1`)).toBe(approved);
        expect(await world.remote(`${head}:docs/moved.md`)).not.toBe("");
        expect(ticket()?.data.looked?.qa).toBe(head);
        expect(ticket()?.data.checked).toBe(head);
        expect(world.posts(7).at(-1)).toContain(
          "only today's master was added",
        );

        // GitHub's rules: its own checks have to run, and a stranger's thread counts.
        world.changeGh((s) => {
          s.ci = "refused";
          s.reviewComments.push({
            id: 900,
            pr: 101,
            body: "Hello",
            path: "README.md",
            line: 1,
            subject_type: "line",
            user: { login: "stranger" },
          });
        });
        world.command("merge", 7, { commit: head });
        await world.run();
        expect(ticket()?.note).toContain("GitHub blocks this merge");
        world.changeGh((s) => (s.ci = "pass"));
        world.command("retry", 7);
        await world.run();
        expect(ticket()?.note).toContain("Someone else started a thread");
        world.changeGh((s) => {
          for (const c of s.reviewComments) c.resolved = true;
        });
        world.command("retry", 7);
        await world.run();
        expect(ticket()?.step, ticket()?.note).toBe("merged");
        expect(
          world.gh().actions.filter((a) => a.startsWith("merge:")),
        ).toEqual([`merge:${head}`]);
        expect(world.gh().merges).toHaveLength(1);
        expect(world.gh().prs).toMatchObject([
          { draft: false, head: "feature/7-add-sum-helper" },
        ]);
        // No container or volume of a run is left.
        for (const list of [
          ["ps", "-aq"],
          ["volume", "ls", "-q"],
        ])
          expect(
            execFileSync("docker", [
              ...list,
              "--filter",
              "name=luma-flow-run-",
            ]).toString(),
          ).toBe("");
      } catch (error) {
        // The last problem often hides the first one, so the logs stay.
        const kept = mkdtempSync(path.join(tmpdir(), "luma-flow-failed-"));
        for (const folder of ["logs", "runs"])
          cpSync(path.join(world.home, folder), path.join(kept, folder), {
            recursive: true,
          });
        console.error(`The logs of this run are in ${kept}`);
        throw error;
      } finally {
        await box?.shutDown();
        await exec("docker", ["network", "rm", ...Object.values(NET)]);
        await exec("docker", ["volume", "rm", "luma-flow-packages"]);
        // Only this test's own image, by its exact name.
        if (box)
          execFileSync("docker", ["image", "rm", box.image], {
            stdio: "ignore",
          });
        world.remove();
        rmSync(dir, { recursive: true, force: true });
      }
    });
  },
);
