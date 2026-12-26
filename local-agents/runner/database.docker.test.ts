// @vitest-environment node
// Runs the runner's own check step for a ticket that needs sign-in, in real containers with a real
// test database. Needs Docker, so it only runs with LUMA_DOCKER_TESTS=1. It never starts Claude.
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Its own containers and ports, so it can run while the project owner's runner is on.
vi.hoisted(() => {
  process.env.LUMA_DOCKER_NAME = "luma-signin";
});

import { TestDatabase } from "./database.ts";
import { exec } from "./exec.ts";
import { Repo } from "./repo.ts";
import { type CommandResult, DockerSandbox, NET } from "./sandbox.ts";

const root = path.resolve(import.meta.dirname, "../..");
const BRANCH = "feature/7-sign-in";

/** What a ticket's own test does: sign in, ask for a reset email, and read it in the inbox. */
const signIn = `
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const inbox = process.env.E2E_MAILPIT_URL;
const say = (name, value) => console.log(name + "=" + JSON.stringify(value));
const call = (path, body) => fetch(url + "/auth/v1/" + path, { method: "POST", headers: { apikey: key, authorization: "Bearer " + key, "content-type": "application/json" }, body: JSON.stringify(body) });
(async () => {
  say("addresses", [url, inbox]);
  const email = "helper@example.com";
  say("short", (await call("admin/users", { email, password: "1234567", email_confirm: true })).status);
  say("long", (await call("admin/users", { email, password: "12345678", email_confirm: true })).status);
  say("signed in", (await call("token?grant_type=password", { email, password: "12345678" })).status);
  say("asked", (await call("recover", { email })).status);
  let mail;
  for (let i = 0; i < 40 && !mail; i++) {
    mail = (await (await fetch(inbox + "/api/v1/messages")).json()).messages?.[0];
    if (!mail) await new Promise((r) => setTimeout(r, 250));
  }
  say("subject", mail?.Subject);
  say("text", (await (await fetch(inbox + "/api/v1/message/" + mail.ID)).json()).HTML.includes("From the ticket"));
  // Ask the inbox to open the email's links: to a website, and to the Mac.
  const links = (await (await fetch(inbox + "/api/v1/message/" + mail.ID + "/link-check")).json()).Links;
  say("opened", links.filter((l) => l.StatusCode > 0 && l.StatusCode < 400).map((l) => l.URL));
  say("links", links.length);
})().catch((e) => { console.log(e); process.exit(1); });`;

describe.skipIf(process.env.LUMA_DOCKER_TESTS !== "1")(
  "the checks of a ticket that needs sign-in",
  { timeout: 600_000 },
  () => {
    const dir =
      process.env.LUMA_DOCKER_TESTS === "1"
        ? mkdtempSync(path.join(homedir(), ".luma-signin-"))
        : "";
    const origin = path.join(dir, "origin");
    const repo = new Repo(path.join(dir, "home"), origin);
    const box = new DockerSandbox(
      repo,
      new TestDatabase(root, path.join(dir, "home")),
      path.join(import.meta.dirname, "container"),
      "made-up",
    );
    let results: CommandResult[] = [];

    beforeAll(async () => {
      mkdirSync(path.join(dir, "home"));
      const git = (...args: string[]) =>
        execFileSync("git", args, { encoding: "utf8" }).trim();
      git("clone", "-q", "--no-hardlinks", root, origin);
      git("-C", origin, "checkout", "-q", "-B", "master");
      git("-C", origin, "checkout", "-q", "-b", BRANCH);
      const file = path.join(origin, "supabase/config.jsonc");
      const edit = (from: string, to: string) => {
        const text = readFileSync(file, "utf8");
        expect(text).toContain(from);
        writeFileSync(file, text.replace(from, to));
      };
      edit('"minimum_password_length": 6', '"minimum_password_length": 8');
      edit('"max_rows": 1000', '"max_rows": 5');
      edit(
        '"otp_expiry": 3600,',
        '"otp_expiry": 3600, "template": { "recovery": { "subject": "Reset it", "content_path": "./supabase/templates/recovery.html" } },',
      );
      mkdirSync(path.join(origin, "supabase/templates"), { recursive: true });
      writeFileSync(
        path.join(origin, "supabase/templates/recovery.html"),
        '<p>From the ticket</p><a href="https://example.com/">a</a><a href="http://host.docker.internal:54321/">b</a><a href="{{ .SiteURL }}">c</a>',
      );
      writeFileSync(path.join(origin, "sign-in.cjs"), signIn);
      git("-C", origin, "add", "-A");
      git(
        ...["-C", origin, "-c", "user.name=t", "-c", "user.email=t@t.invalid"],
        ...["commit", "-q", "-m", "ticket"],
      );
      await repo.init();
      await repo.fetchMaster();
      await repo.fetchBranch(BRANCH);
      await box.prepare();
      results = await box.checks({
        issue: 7,
        dir: path.join(dir, "home/run"),
        branch: BRANCH,
        commit: git("-C", origin, "rev-parse", "HEAD"),
        commands: [
          { name: "sign-in", run: ["node", "sign-in.cjs"] },
          { name: "broken", run: ["sh", "-c", "echo it broke; exit 1"] },
        ],
        signal: new AbortController().signal,
      });
    }, 600_000);
    afterAll(async () => {
      await box.shutDown();
      await exec("docker", ["network", "rm", ...Object.values(NET)]);
      await exec("docker", ["volume", "rm", "luma-signin-packages"]);
      rmSync(dir, { recursive: true, force: true });
    });

    const said = (name: string): unknown => {
      const log = results[0]?.log ?? "";
      const line = log.split("\n").find((l) => l.startsWith(`${name}=`));
      expect(line, log).toBeDefined();
      return JSON.parse(line!.slice(name.length + 1));
    };

    it("finds the database and the inbox where a developer's computer has them", () => {
      expect(said("addresses")).toEqual([
        "http://127.0.0.1:54321",
        "http://127.0.0.1:54324",
      ]);
      expect(said("signed in")).toBe(200);
    });
    it("uses the ticket's own login settings", () => {
      expect(said("short")).toBe(422);
      expect(said("long")).toBe(200);
    });
    it("puts the app's email in the inbox, with the ticket's text", () => {
      expect(said("asked")).toBe(200);
      expect(said("subject")).toBe("Reset it");
      expect(said("text")).toBe(true);
    });
    it("has an inbox that can't open a website or reach the Mac", () => {
      expect(said("links")).toBe(3);
      expect(said("opened")).toEqual([]);
    });
    it("says in a failed check which settings were ignored, and only there", () => {
      expect(results[0]?.ok).toBe(true);
      expect(results[0]?.log).not.toContain("max_rows");
      expect(results[1]?.log).toMatch(
        /it broke[\s\S]*ignored[\s\S]*api\.max_rows/,
      );
    });
    it("leaves no database and no inbox behind", async () => {
      const left = await exec("docker", ["ps", "-a", "--format", "{{.Names}}"]);
      const mine = left.stdout
        .split("\n")
        .filter((n) => n.includes("luma-signin"));
      expect(mine).toEqual(["luma-signin-gateway"]);
    });
  },
);
