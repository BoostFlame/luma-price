// @vitest-environment node
// Compares a ticket's database types file with a real test database. Needs Docker, so it only
// runs with LUMA_DOCKER_TESTS=1. It never starts Claude.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Its own containers and ports, so it can run while the project owner's runner is on.
vi.hoisted(() => {
  process.env.LUMA_DOCKER_NAME = "luma-types";
});

import { TestDatabase } from "./database.ts";
import { exec } from "./exec.ts";
import { Repo } from "./repo.ts";
import {
  type CommandResult,
  DockerSandbox,
  NET,
  TYPES_CHECK,
} from "./sandbox.ts";

const root = path.resolve(import.meta.dirname, "../..");
const BRANCH = "feature/7-sums";

describe.skipIf(process.env.LUMA_DOCKER_TESTS !== "1")(
  "the database types of a ticket that adds a table",
  { timeout: 600_000 },
  () => {
    const dir =
      process.env.LUMA_DOCKER_TESTS === "1"
        ? mkdtempSync(path.join(homedir(), ".luma-types-"))
        : "";
    const origin = path.join(dir, "origin");
    const repo = new Repo(path.join(dir, "home"), origin);
    const box = new DockerSandbox(
      repo,
      new TestDatabase(root, path.join(dir, "home")),
      path.join(import.meta.dirname, "container"),
      "made-up",
    );
    let types: CommandResult | undefined;

    beforeAll(async () => {
      mkdirSync(path.join(dir, "home"));
      const git = (...args: string[]) =>
        execFileSync("git", ["-C", origin, ...args], {
          encoding: "utf8",
        }).trim();
      execFileSync("git", ["clone", "-q", "--no-hardlinks", root, origin]);
      git("checkout", "-q", "-B", "master");
      git("checkout", "-q", "-b", BRANCH);
      writeFileSync(
        path.join(origin, "supabase/migrations/20990101000000_zz_sums.sql"),
        "create table public.zz_sums (id uuid primary key, total integer);",
      );
      git("add", "-A");
      git(
        ...["-c", "user.name=t", "-c", "user.email=t@t.invalid"],
        ...["commit", "-q", "-m", "ticket"],
      );
      await repo.init();
      await repo.fetchMaster();
      await repo.fetchBranch(BRANCH);
      await box.prepare();
      const results = await box.checks({
        issue: 7,
        dir: path.join(dir, "home/run"),
        branch: BRANCH,
        commit: git("rev-parse", "HEAD"),
        commands: [],
        types: true,
        signal: new AbortController().signal,
      });
      types = results.find((r) => r.name === TYPES_CHECK);
    }, 600_000);
    afterAll(async () => {
      await box.shutDown();
      await exec("docker", ["network", "rm", ...Object.values(NET)]);
      await exec("docker", ["volume", "rm", "luma-types-packages"]);
      rmSync(dir, { recursive: true, force: true });
    });

    it("gives the exact lines that are missing, and nothing else", () => {
      expect(types?.ok).toBe(false);
      const lines = (types?.log ?? "").split("\n");
      const at = lines.findIndex((l) => l.startsWith("@@"));
      const changed = lines.slice(at).filter((l) => /^[+-]/.test(l));
      expect(changed).toContain("+      zz_sums: {");
      expect(changed).toContain("+          total: number | null;");
      // One place, and nothing to take away: the rest of the file matches the real tables.
      expect(lines.filter((l) => l.startsWith("@@"))).toHaveLength(1);
      expect(changed.filter((l) => l.startsWith("-"))).toEqual([]);
      // The Mac's folders never reach an agent or GitHub.
      expect(types?.log).not.toContain(homedir());
    });
  },
);
