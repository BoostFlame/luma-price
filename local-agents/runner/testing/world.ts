import { execFileSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { claudeArgs, readClaude } from "../claude.ts";
import { exec, must } from "../exec.ts";
import { GitHub } from "../github.ts";
import { Logger } from "../log.ts";
import { Repo } from "../repo.ts";
import type {
  AgentJob,
  AgentRun,
  CheckJob,
  CommandResult,
  Sandbox,
} from "../sandbox.ts";
import { Store } from "../store.ts";
import { Worker } from "../worker.ts";

const HERE = import.meta.dirname;
const RULES = path.resolve(HERE, "../../..");

export class Crash extends Error {}
type Turn = {
  answer?: unknown;
  write?: Record<string, string | null>;
  commits?: [string, string[]][];
  reset?: string;
  limit?: number;
  credits?: boolean;
};
type GitHubState = {
  down?: boolean;
  nextId: number;
  issues: {
    number: number;
    title: string;
    body: string;
    state: string;
    labels: { name: string }[];
  }[];
  events: Record<string, unknown>[];
  comments: {
    id: number;
    issue: number;
    user: { login: string; type: string };
    created_at: string;
    body: string;
  }[];
  prs: { title: string; body: string; head: string; draft: boolean }[];
};
export const TEST_FILE = "src/lib/sum.test.ts";
export const CODE_FILE = "src/lib/sum.ts";

/** A whole small world on disk: a GitHub, a repository, a Claude and the runner's saved state. */
export class World {
  readonly dir = mkdtempSync(path.join(tmpdir(), "luma-runner-"));
  readonly home = path.join(this.dir, "home");
  readonly origin: string;
  private readonly makeSandbox: (repo: Repo) => Sandbox;
  private readonly github = path.join(this.dir, "github.json");
  private readonly claude = path.join(this.dir, "claude.json");
  clock = Date.now();
  /** Points passed so far, and the one to crash at. */
  points: string[] = [];
  crashAt = -1;
  /** What the checks answer, by default as if everything went to plan. */
  checks: (job: CheckJob) => CommandResult[] = (job) => this.goodChecks(job);
  checkRuns: string[] = [];
  store: Store;
  worker: Worker;

  /** By default a tiny repository and no Docker. The Docker test brings its own. */
  constructor(
    options: {
      origin?: string;
      sandbox?: (repo: Repo, home: string) => Sandbox;
    } = {},
  ) {
    mkdirSync(this.home);
    this.makeSandbox = (repo) =>
      options.sandbox?.(repo, this.home) ?? this.sandbox(repo);
    this.origin = options.origin ?? path.join(this.dir, "origin.git");
    if (!options.origin) this.smallRepository();
    writeFileSync(
      this.github,
      JSON.stringify({
        nextId: 1,
        issues: [],
        events: [],
        comments: [],
        prs: [],
      }),
    );
    writeFileSync(this.claude, JSON.stringify({ turns: [], calls: [] }));
    // `gh` is found by path, so the stand-in gets its settings from a small wrapper.
    const gh = path.join(this.dir, "gh");
    writeFileSync(
      gh,
      `#!/bin/sh\nFAKE_GITHUB='${this.github}' exec '${process.execPath}' '${HERE}/fake-gh.mjs' "$@"\n`,
    );
    chmodSync(gh, 0o755);
    ({ store: this.store, worker: this.worker } = this.open());
  }

  private smallRepository() {
    const work = path.join(this.dir, "work");
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", work, ...args]);
    execFileSync("git", ["init", "-q", "-b", "master", work]);
    writeFileSync(path.join(work, "README.md"), "hello\n");
    git("add", ".");
    git(
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t.invalid",
      "commit",
      "-q",
      "-m",
      "start",
    );
    execFileSync("git", ["clone", "-q", "--bare", work, this.origin]);
  }
  private open() {
    const store = new Store(this.home, () => this.clock);
    const gh = path.join(this.dir, "gh");
    const repo = new Repo(this.home, this.origin, gh);
    const worker = new Worker({
      store,
      repo,
      github: new GitHub(gh),
      sandbox: this.makeSandbox(repo),
      log: new Logger(this.home, true),
      rules: RULES,
      home: this.home,
      secrets: ["very-secret-token"],
      at: (point) => {
        this.points.push(point);
        if (this.points.length - 1 === this.crashAt) throw new Crash(point);
      },
    });
    return { store, worker };
  }
  /** As if the Mac restarted: only what is on disk is left. */
  restart() {
    this.store.close();
    ({ store: this.store, worker: this.worker } = this.open());
  }
  remove() {
    this.store.close();
    rmSync(this.dir, { recursive: true, force: true });
  }

  /** Works until there is nothing left to do. */
  async run(): Promise<void> {
    await must("git", [
      "init",
      "-q",
      "--bare",
      path.join(this.home, "repo.git"),
    ]);
    this.clock += 61_000;
    for (let i = 0; i < 60; i++) if (!(await this.worker.tick())) return;
    throw new Error("The runner never came to rest");
  }

  gh(): GitHubState {
    return JSON.parse(readFileSync(this.github, "utf8")) as GitHubState;
  }
  changeGh(change: (state: GitHubState) => void) {
    const state = this.gh();
    change(state);
    writeFileSync(this.github, JSON.stringify(state));
  }
  addIssue(
    number: number,
    options: {
      labels?: string[];
      body?: string;
      by?: string;
      at?: string;
    } = {},
  ) {
    const labels = ["ready", ...(options.labels ?? ["feature", "risk:low"])];
    this.changeGh((s) => {
      s.issues.push({
        number,
        title: "Add a sum helper",
        body: options.body ?? "- [ ] AC-1 It adds",
        state: "open",
        labels: labels.map((name) => ({ name })),
      });
      this.label(s, number, "ready", options.by, options.at);
    });
  }
  label(
    state: GitHubState,
    issue: number,
    name: string,
    by = "BoostFlame",
    at = `2026-12-23T10:00:${issue % 60}Z`,
  ) {
    const type = by.endsWith("[bot]") ? "Bot" : "User";
    state.events.push({
      id: state.nextId++,
      issue,
      event: "labeled",
      label: { name },
      created_at: at,
      actor: { login: by, type },
    });
  }
  say(issue: number, body: string, login = "BoostFlame") {
    this.changeGh((s) =>
      s.comments.push({
        id: s.nextId++,
        issue,
        user: { login, type: "User" },
        created_at: "2026-12-23T12:00:00Z",
        body,
      }),
    );
  }
  posts(issue: number): string[] {
    return this.gh()
      .comments.filter(
        (c) => c.issue === issue && c.body.includes("luma-runner:"),
      )
      .map((c) => c.body);
  }
  command(
    type: string,
    issue: number | null,
    payload: Record<string, unknown> = {},
  ): string {
    const key = `command:${Math.random()}`;
    this.store.addEvent(key, type, issue, payload);
    return key;
  }

  turns(...turns: Turn[]) {
    const state = JSON.parse(readFileSync(this.claude, "utf8")) as {
      turns: Turn[];
    };
    state.turns.push(...turns);
    writeFileSync(this.claude, JSON.stringify(state));
  }
  calls(): { args: string[]; prompt: string }[] {
    return (
      JSON.parse(readFileSync(this.claude, "utf8")) as {
        calls: { args: string[]; prompt: string }[];
      }
    ).calls;
  }
  async remote(ref: string): Promise<string> {
    return (
      await exec("git", [
        "--git-dir",
        this.origin,
        "rev-parse",
        "-q",
        "--verify",
        ref,
      ])
    ).stdout.trim();
  }

  /** New tests fail because the code is missing; the five checks pass. */
  goodChecks(job: CheckJob): CommandResult[] {
    const first = job.commands.length < 5;
    const unit = first
      ? {
          testResults: [
            {
              name: `/workspace/${TEST_FILE}`,
              status: "failed",
              message:
                'Error: Failed to resolve import "./sum" from "src/lib/sum.test.ts"',
              assertionResults: [],
            },
          ],
        }
      : {
          testResults: [
            {
              name: `/workspace/${TEST_FILE}`,
              status: "passed",
              assertionResults: [{ title: "adds", status: "passed" }],
            },
          ],
        };
    return job.commands.map((c) => ({
      name: c.name,
      ok: !first,
      log: "",
      report:
        c.name === "unit"
          ? JSON.stringify(unit)
          : c.name === "e2e"
            ? "{}"
            : null,
    }));
  }

  /** Runs the stand-in Claude in a plain folder, with the container's own load and export scripts. */
  private sandbox(repo: Repo): Sandbox {
    const scripts = path.resolve(HERE, "../container");
    return {
      cleanUp: () => Promise.resolve(),
      checks: (job) => {
        this.checkRuns.push(job.commands.map((c) => c.name).join(","));
        return Promise.resolve(this.checks(job));
      },
      agent: async (job: AgentJob): Promise<AgentRun> => {
        const workspace = mkdtempSync(path.join(this.dir, "workspace-"));
        const input = path.join(job.dir, "input");
        await repo.bundle(path.join(input, "repo.bundle"), [
          job.base,
          job.start,
        ]);
        const env = {
          ...process.env,
          WORKSPACE: workspace,
          INPUT: input,
          FAKE_CLAUDE: this.claude,
          ...(job.keepCommits ? { KEEP_COMMITS: "1" } : {}),
        };
        await must(
          "sh",
          [path.join(scripts, "load.sh"), job.branch, job.base, job.start],
          { env },
        );
        const done = await exec(
          process.execPath,
          [
            path.join(HERE, "fake-claude.mjs"),
            ...claudeArgs(job.kind, job.schema),
          ],
          { cwd: workspace, env, input: job.prompt },
        );
        const outcome = readClaude(
          done.stdout,
          done.code,
          done.stderr,
          Date.now(),
        );
        if (job.kind === "architect" || outcome.result.kind !== "answer")
          return { ...outcome, files: null, head: null };
        const out = async (name: string, ...args: string[]) => {
          const file = path.join(job.dir, name);
          return (
            await exec("sh", [path.join(scripts, "export.sh"), ...args], {
              env,
              toFile: file,
            })
          ).code === 0
            ? file
            : null;
        };
        const files = await repo.take(
          (await out("files.bundle", "files")) ?? "",
          "refs/luma/export",
          `${path.basename(job.dir)}/files`,
        );
        const commits = await out("commits.bundle", "commits", job.base);
        return {
          ...outcome,
          files,
          head: commits
            ? await repo.take(commits, "HEAD", `${path.basename(job.dir)}/head`)
            : null,
        };
      },
    };
  }
}

export function plan(change: Record<string, unknown> = {}, risk = "low") {
  return {
    status: "ready",
    questions: [],
    explanations: [],
    version_note: {
      what_changed: "First version",
      why: "A new ticket",
      asked_by: "the project owner",
    },
    plan: {
      in_short: "Prices can be added up.",
      risk: { level: risk, reason: "Only a helper." },
      decisions: [],
      what_could_go_wrong: [],
      tests: [
        {
          criterion: "AC-1",
          file: TEST_FILE,
          test: "adds",
          type: "unit",
          expected_today: "fail",
          why_today: "There is no sum",
        },
      ],
      files: [{ path: CODE_FILE, action: "add", change: "Export sum" }],
      steps: [{ do: "Add sum.", true_after: "The test passes." }],
      technical_choices: [],
      not_included: [],
      ...change,
    },
  };
}
export const questions = (...texts: string[]) => ({
  status: "questions",
  questions: texts.map((question, i) => ({
    number: i + 1,
    question,
    options: ["Yes", "No"],
    recommendation: "Yes",
    why: "It is simpler",
  })),
  explanations: [],
  version_note: null,
  plan: null,
});
const TEST_TEXT =
  'import { sum } from "./sum";\nit("adds", () => expect(sum(1, 2)).toBe(3));\n';
export const writesTests: Turn = {
  write: { [TEST_FILE]: TEST_TEXT },
  answer: {
    status: "done",
    blocked_reason: null,
    tests: [
      {
        criterion: "AC-1",
        file: TEST_FILE,
        name: "adds",
        expected_today: "fail",
        expected_failure: "sum.ts is missing",
      },
    ],
    by_screenshot: [],
    summary: "Written",
  },
};
export const built = (change: Record<string, unknown> = {}) => ({
  status: "done",
  blocked_reason: null,
  departures: [],
  test_changes: [],
  replies: [],
  pr_title: "feat: add sum",
  pr_body: "Closes #7\n\nAdds sum.",
  handoff: { what_changed: [], risky_spots: [], suggested_test_areas: [] },
  summary: "Built",
  ...change,
});
export const writesCode = (issue = 7): Turn => ({
  write: {
    [CODE_FILE]: "export const sum = (a: number, b: number) => a + b;\n",
  },
  commits: [[`feat(#${issue}): add sum`, [CODE_FILE, TEST_FILE]]],
  answer: built({ pr_body: `Closes #${issue}\n\nAdds sum.` }),
});
