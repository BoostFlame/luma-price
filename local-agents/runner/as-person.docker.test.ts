// @vitest-environment node
// Starts QA's container as the runner does, with the built app and a real test database, and asks
// the database as each sample account. Needs Docker, so it only runs with LUMA_DOCKER_TESTS=1.
// A stand-in takes Claude's place, so it costs nothing.
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Its own containers and ports, so it can run while the project owner's runner is on.
vi.hoisted(() => {
  process.env.LUMA_DOCKER_NAME = "luma-person";
});

import { TestDatabase } from "./database.ts";
import { exec } from "./exec.ts";
import { Repo } from "./repo.ts";
import { DockerSandbox, NET } from "./sandbox.ts";

const root = path.resolve(import.meta.dirname, "../..");
const BRANCH = "feature/7-notes";
// A table of the test's own, so this doesn't depend on what the app has.
const MIGRATION = `
create table public.notes (id int primary key, body text not null check (body <> ''));
insert into public.notes values (1, 'first');
alter table public.notes enable row level security;
revoke all on public.notes from public, anon, authenticated;
grant select, insert, update, delete on public.notes to authenticated;
create policy r on public.notes for select to authenticated using (
  exists (select 1 from public.profiles where id = auth.uid() and active));
create policy w on public.notes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
`;
const ASKED = {
  "admin reads": ["admin", "read", "notes"],
  "helper reads": ["helper", "read", "notes"],
  "deactivated reads": ["deactivated", "read", "notes"],
  "signed out reads": ["signed-out", "read", "notes"],
  "helper adds": ["helper", "add", "notes", "id=2", "body=x"],
  "helper changes": ["helper", "change", "notes", "id=eq.1", "body=x"],
  "helper deletes": ["helper", "delete", "notes", "id=eq.1"],
  "deactivated adds": ["deactivated", "add", "notes", "id=2", "body=x"],
  "still the same": ["admin", "read", "notes"],
  "admin adds nothing": ["admin", "add", "notes", "id=2", "body="],
  "admin adds": ["admin", "add", "notes", "id=2", "body=Azúcar 1 kg"],
};
const standIn = `#!/usr/bin/env node
const { spawnSync } = require("node:child_process");
const said = {};
for (const [name, args] of Object.entries(${JSON.stringify(ASKED)})) {
  const run = spawnSync("as-person", args, { encoding: "utf8" });
  said[name] = run.stdout + run.stderr;
}
const service = Object.values(process.env).some((v) => v.startsWith("sb_secret_") || (v.split(".").length === 3 && Buffer.from(v.split(".")[1], "base64url").toString().includes("service_role")));
console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, structured_output: { said, service } }));
`;

describe.skipIf(process.env.LUMA_DOCKER_TESTS !== "1")(
  "as-person in QA's container",
  { timeout: 1_200_000 },
  () => {
    const dir =
      process.env.LUMA_DOCKER_TESTS === "1"
        ? mkdtempSync(path.join(homedir(), ".luma-person-"))
        : "";
    const home = path.join(dir, "home");
    const origin = path.join(dir, "origin");
    const context = path.join(dir, "container");
    let box: DockerSandbox | undefined;
    let answer: { said: Record<string, string>; service: boolean };

    beforeAll(async () => {
      mkdirSync(home);
      cpSync(path.join(import.meta.dirname, "container"), context, {
        recursive: true,
      });
      writeFileSync(path.join(context, "claude"), standIn, { mode: 0o755 });
      appendFileSync(
        path.join(context, "Dockerfile"),
        "\nCOPY claude /opt/stand-in/claude\nENV PATH=/opt/stand-in:$PATH\n",
      );
      const git = (...args: string[]) =>
        execFileSync("git", args, { encoding: "utf8" }).trim();
      git("clone", "-q", "--no-hardlinks", root, origin);
      git("-C", origin, "checkout", "-q", "-B", "master");
      git("-C", origin, "checkout", "-q", "-b", BRANCH);
      writeFileSync(
        path.join(origin, "supabase/migrations/20990101000000_notes.sql"),
        MIGRATION,
      );
      git("-C", origin, "add", "-A");
      git(
        ...["-C", origin, "-c", "user.name=t", "-c", "user.email=t@t.invalid"],
        ...["commit", "-q", "-m", "ticket"],
      );
      const repo = new Repo(home, origin);
      await repo.init();
      await repo.fetchMaster();
      await repo.fetchBranch(BRANCH);
      box = new DockerSandbox(
        repo,
        new TestDatabase(root, home),
        context,
        "made-up",
      );
      await box.prepare();
      const run = path.join(home, "run");
      mkdirSync(path.join(run, "input"), { recursive: true });
      const done = await box.agent({
        kind: "qa",
        issue: 7,
        dir: run,
        branch: BRANCH,
        base: git("-C", origin, "rev-parse", "master"),
        start: git("-C", origin, "rev-parse", "HEAD"),
        keepCommits: true,
        schema: "{}",
        prompt: "",
        app: true,
        signal: new AbortController().signal,
      });
      expect(done.result).toMatchObject({ kind: "answer" });
      if (done.result.kind === "answer")
        answer = done.result.answer as typeof answer;
    }, 1_200_000);
    afterAll(async () => {
      await box?.shutDown();
      await exec("docker", ["network", "rm", ...Object.values(NET)]);
      await exec("docker", ["volume", "rm", "luma-person-packages"]);
      // Only this test's own image, by its exact name.
      if (box) await exec("docker", ["image", "rm", box.image]);
      rmSync(dir, { recursive: true, force: true });
    });

    it("lets the database's own rules decide for each account", () => {
      const { said } = answer;
      expect(said["admin reads"]).toContain("1 row(s)");
      expect(said["helper reads"]).toContain("1 row(s)");
      expect(said["deactivated reads"]).toContain("0 row(s)");
      expect(said["signed out reads"]).toContain("REFUSED");
      expect(said["helper adds"]).toMatch(/REFUSED[\s\S]*42501/);
      expect(said["helper changes"]).toContain("Nothing changed");
      expect(said["helper deletes"]).toContain("Nothing changed");
      expect(said["deactivated adds"]).toMatch(/REFUSED[\s\S]*42501/);
      expect(said["still the same"]).toContain('"body": "first"');
      expect(said["admin adds nothing"]).toMatch(/REFUSED[\s\S]*23514/);
      expect(said["admin adds"]).toContain("Azúcar 1 kg");
    });
    it("gives QA no service key", () => {
      expect(answer.service).toBe(false);
    });
  },
);
