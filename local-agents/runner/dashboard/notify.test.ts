// @vitest-environment node
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { identity } from "../commands.ts";
import { agentFiles, loginOff, loginOn } from "./login.ts";
import { Notifier } from "./notify.ts";
import { Desk, mergeData } from "./testing.ts";

let d: Desk;
let sent: string[];
let now: number;
const make = () =>
  new Notifier(
    d.store,
    (text) => (sent.push(text), Promise.resolve()),
    () => now,
  );
let n: Notifier;
beforeEach(() => {
  d = new Desk();
  sent = [];
  now = Date.now();
  d.store.setMeta("worker", identity(process.pid));
  n = make();
});
afterEach(() => d.remove());

it("tells about each thing once, also after a restart of the dashboard", async () => {
  await n.look();
  d.ticket(
    17,
    "merge_approval",
    mergeData({ reasons: ["secret reason"] }),
    "secret note",
  );
  d.ticket(21, "answers");
  d.ticket(24, "approval");
  d.ticket(26, "needs_owner", {}, "secret note");
  d.finding(17, { private: true, title: "secret title", body: "secret body" });
  await n.look();
  await n.look();
  await make().look();
  expect(sent).toHaveLength(5);
  expect(sent.join("\n")).not.toMatch(/secret|Change a product|Search by/);
  for (const issue of [17, 21, 24, 26])
    expect(sent.join()).toContain(`Ticket ${issue}`);
  // The next thing on the same ticket is a new one.
  d.store.move(d.store.ticket(24)!, "merged");
  await n.look();
  expect(sent.at(-1)).toContain("merged");
  expect(sent).toHaveLength(6);
});

it("says nothing about old merges the first time, or a wait that ends by itself", async () => {
  d.ticket(12, "merged");
  d.store.setTimer("limit", now + 60_000, "limit");
  d.store.setMeta("paused", "Paused by the project owner");
  await n.look();
  expect(sent).toEqual([]);
});

it("tells when the runner is stuck, but not during a short restart", async () => {
  d.store.setMeta("worker", "999999 long ago");
  await n.look();
  expect(sent).toEqual([]);
  now += 4 * 60_000;
  await n.look();
  await n.look();
  expect(sent).toHaveLength(1);
  // It works again, and stops again later: that is something new.
  d.store.setMeta("worker", identity(process.pid));
  await n.look();
  d.store.setMeta("worker", "999999 long ago");
  await n.look();
  now += 4 * 60_000;
  await n.look();
  expect(sent).toHaveLength(2);
});

it("stays quiet when the project owner turned the runner off", async () => {
  d.store.setMeta("worker", null);
  now += 60 * 60_000;
  await n.look();
  expect(sent).toEqual([]);
});

describe("starting with the Mac", () => {
  it.skipIf(process.platform !== "darwin")(
    "turns on and off with macOS's own command, and leaves nothing behind",
    async () => {
      const dir = mkdtempSync(path.join(tmpdir(), "luma-login-"));
      const before = { HOME: process.env.HOME, PATH: process.env.PATH };
      try {
        // A stand-in, so this test never changes what starts on this Mac.
        writeFileSync(
          path.join(dir, "launchctl"),
          `#!/bin/sh\necho "$1 $2 \${3##*/}" >> "${dir}/calls"\n`,
          { mode: 0o755 },
        );
        process.env.HOME = dir;
        process.env.PATH = `${dir}:${before.PATH}`;
        const agents = path.join(dir, "Library/LaunchAgents");
        const home = path.join(dir, "state");
        await expect(loginOn(home)).rejects.toThrow("no approved copy");
        expect(existsSync(agents)).toBe(false);
        mkdirSync(path.join(home, "approved/current/local-agents/"), {
          recursive: true,
        });
        writeFileSync(
          path.join(home, "approved/current/local-agents/luma"),
          "",
        );
        await loginOn(home);
        expect(readdirSync(agents)).toHaveLength(2);
        const calls = readFileSync(path.join(dir, "calls"), "utf8");
        expect(calls).toMatch(
          /bootstrap gui\/\d+ com\.lumaprice\.agents\.runner\.plist\n/,
        );
        await loginOff(home);
        expect(readdirSync(agents)).toEqual([]);
      } finally {
        Object.assign(process.env, before);
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  it.skipIf(process.platform !== "darwin")(
    "makes files that macOS accepts, without any secret",
    () => {
      const dir = mkdtempSync(path.join(tmpdir(), "luma-login-"));
      try {
        const files = agentFiles("/Users/x & y/.luma-agents");
        expect(files.map((f) => f.name)).toEqual([
          "com.lumaprice.agents.runner.plist",
          "com.lumaprice.agents.dashboard.plist",
        ]);
        for (const { name, text } of files) {
          writeFileSync(path.join(dir, name), text);
          const read = JSON.parse(
            execFileSync("plutil", [
              "-convert",
              "json",
              "-o",
              "-",
              path.join(dir, name),
            ]).toString(),
          ) as { ProgramArguments: string[]; RunAtLoad: boolean };
          expect(read.RunAtLoad).toBe(true);
          // The approved copy, never the project owner's own folder.
          expect(read.ProgramArguments[1]).toBe(
            "/Users/x & y/.luma-agents/approved/current/local-agents/luma",
          );
          expect(text).not.toMatch(/token|sk-ant/i);
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});
