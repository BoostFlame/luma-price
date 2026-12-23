// @vitest-environment node
import {
  chmodSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readClaude, resetTime } from "./claude.ts";
import { readCommand } from "./commands.ts";
import { ownSettings } from "./database.ts";
import { GitHub } from "./github.ts";
import { clean, readAnswers } from "./render.ts";
import { problems, type Schema } from "./schema.ts";
import type { Question } from "./store.ts";
import { readToken } from "./token.ts";

const root = path.resolve(import.meta.dirname, "../..");
const lines = (...messages: unknown[]) =>
  messages.map((m) => JSON.stringify(m)).join("\n");
const NOW = Date.parse("2026-12-23T12:00:00Z");

describe("what Claude answers", () => {
  const read = (stdout: string, code = 0, stderr = "") =>
    readClaude(stdout, code, stderr, NOW);
  it("takes the structured answer", () => {
    expect(
      read(
        lines({ type: "result", is_error: false, structured_output: { a: 1 } }),
      ).result,
    ).toEqual({ kind: "answer", answer: { a: 1 } });
  });
  it("reads the reset time of a limit", () => {
    const stdout = lines(
      {
        type: "rate_limit_event",
        rate_limit_info: { status: "rejected", resetsAt: NOW / 1000 + 60 },
      },
      {
        type: "result",
        is_error: true,
        result: "You've hit your session limit",
      },
    );
    expect(read(stdout, 1).result).toMatchObject({
      kind: "limit",
      until: NOW + 60_000,
    });
    expect(
      read(
        lines({
          type: "result",
          is_error: true,
          result: "You've hit your weekly limit · resets 3pm",
        }),
        1,
      ).result,
    ).toMatchObject({
      kind: "limit",
      until: Date.parse("2026-12-23T15:00:00Z"),
    });
  });
  it("says when a limit has no reset time", () => {
    expect(read("", 1, "Claude usage limit reached").result).toMatchObject({
      kind: "limit",
      until: null,
    });
    expect(resetTime("resets soon", NOW)).toBeNull();
  });
  it("tells a refused sign-in from other failures", () => {
    expect(read("", 1, "Invalid bearer token").result.kind).toBe("sign_in");
    expect(read("", 137, "").result).toEqual({
      kind: "failed",
      reason: "claude stopped with code 137",
    });
    expect(
      read(lines({ type: "result", is_error: false, result: "Done!" })).result
        .kind,
    ).toBe("failed");
  });
  it("notices paid credits", () => {
    expect(
      read(
        lines({
          type: "rate_limit_event",
          rate_limit_info: { status: "allowed", isUsingOverage: true },
        }),
      ).creditsOn,
    ).toBe(true);
    expect(
      read(
        lines({
          type: "rate_limit_event",
          rate_limit_info: { status: "allowed" },
        }),
      ).creditsOn,
    ).toBe(false);
  });
});

describe("text that goes to GitHub", () => {
  it("has no keys, hidden markers or mentions", () => {
    const text = clean(
      "my-token sk-ant-oat01-abc_DEF <!<!---- luma-runner:7:plan:1 --> @someone a@b.c `@/lib/x`",
      ["my-token"],
    );
    expect(text).not.toMatch(/my-token|sk-ant|<!--|-->| @someone/);
    expect(text).toContain("a@b.c");
    expect(text).toContain("`@/lib/x`");
  });
});

it("reads answers in the ways people write them", () => {
  const open = [1, 2, 3].map(
    (number) => ({ number, recommendation: `r${number}` }) as Question,
  );
  const read = (text: string) => Object.fromEntries(readAnswers(text, open));
  expect(read("OK to all")).toEqual({ 1: "r1", 2: "r2", 3: "r3" });
  expect(read("ok to all\n2: only Admins\nand Helpers")).toEqual({
    1: "r1",
    2: "only Admins and Helpers",
    3: "r3",
  });
  expect(read("1. yes\n**3)** no\n\nthanks")).toEqual({ 1: "yes", 3: "no" });
  expect(read("Is it ok? 9: x\n9: x\n2:")).toEqual({});
});

describe("a comment that copies the runner's marker", () => {
  it("counts only from the owner's account", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "luma-gh-"));
    const user = (login: string) => ({ login, type: "User" });
    const body = "<!-- luma-runner:7:plan:1 -->";
    const raw = [
      ["BoostFlame", body],
      ["other", body],
      ["BoostFlame", "hi"],
    ].map(([login = "", text], id) => ({
      id,
      user: user(login),
      created_at: "",
      body: text,
    }));
    writeFileSync(
      path.join(dir, "gh"),
      `#!/bin/sh\necho '${JSON.stringify([raw])}'\n`,
    );
    chmodSync(path.join(dir, "gh"), 0o755);
    const comments = await new GitHub(path.join(dir, "gh")).comments(7);
    expect(comments.map((c) => [c.author, c.byPerson])).toEqual([
      ["the runner", false],
      ["someone else, not the project owner", false],
      ["the project owner", true],
    ]);
    rmSync(dir, { recursive: true });
  });
});

describe("commands", () => {
  it("reads complete ones", () => {
    expect(readCommand(["approve", "17", "v2"])).toEqual({
      type: "approve",
      issue: 17,
      payload: { version: 2 },
    });
    expect(readCommand(["answer", "17", "1:", "yes"])).toEqual({
      type: "answer",
      issue: 17,
      payload: { text: "1: yes" },
    });
    expect(readCommand(["pause"])).toEqual({
      type: "pause",
      issue: null,
      payload: {},
    });
  });
  it.each([
    ["approve", "17"],
    ["approve", "17", "latest"],
    ["answer", "17"],
    ["changes", "x", "y"],
    ["stop"],
    ["delete", "17"],
  ])("explains what is missing in %s %s %s", (...args) => {
    expect(() =>
      readCommand(args.filter((a) => typeof a === "string")),
    ).toThrow(/For example|How to use/);
  });
});

describe("the sign-in token", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "luma-token-"));
  });
  afterEach(() => rmSync(dir, { recursive: true }));
  const keychain = (script: string) => {
    writeFileSync(path.join(dir, "security"), `#!/bin/sh\n${script}\n`);
    chmodSync(path.join(dir, "security"), 0o755);
    return readToken(path.join(dir, "security"));
  };
  it("comes from the Keychain", async () => {
    const token = `sk-ant-oat01-${"a".repeat(60)}`;
    expect(await keychain(`echo ${token}`)).toBe(token);
  });
  it("explains what to do when it's missing, and never shows a wrong one", async () => {
    await expect(keychain("exit 44")).rejects.toThrow("claude setup-token");
    const wrong = `sk-ant-api03-${"b".repeat(60)}`;
    const error = await keychain(`echo ${wrong}`).catch((e: Error) => e);
    expect(String(error)).toContain("doesn't look like");
    expect(String(error)).not.toContain("bbbb");
  });
});

it("gives the test database its own name and ports", () => {
  const settings = ownSettings(
    readFileSync(path.join(root, "supabase/config.jsonc"), "utf8"),
  );
  expect(settings).toContain('"project_id": "luma-agents"');
  expect(settings).not.toMatch(/\b5432\d\b/);
  expect(() => ownSettings('{ "project_id": "renamed" }')).toThrow(
    "changed shape",
  );
});

it("understands every rule the agents' answer formats use", () => {
  const folder = path.join(root, "local-agents/schemas");
  for (const name of readdirSync(folder)) {
    const schema = JSON.parse(
      readFileSync(path.join(folder, name), "utf8"),
    ) as Schema;
    expect(problems(schema, {}), name).not.toEqual([]);
  }
});
