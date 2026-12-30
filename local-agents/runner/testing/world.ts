import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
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

import { claudeArgs, readClaude, WRITERS } from "../claude.ts";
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
const HUMAN_PATHS = ".github/human-review-paths.txt";
const RULES = path.resolve(HERE, "../../..");

export class Crash extends Error {}
type Turn = {
  answer?: unknown;
  write?: Record<string, string | { base64: string } | null>;
  commits?: [string, string[]][];
  reset?: string;
  limit?: number;
  credits?: boolean;
};
type GitHubState = {
  down?: boolean;
  nextId: number;
  /** How GitHub's own checks go once a PR is ready. */
  ci: "pass" | "refused" | "failed" | "unclear" | "pending" | "skipped";
  mergeable: boolean | null;
  /** The rules on master: enforced, not there, or not available on a private free repository. */
  rules: "enforced" | "none" | "private";
  /** GitHub's words when it refuses every merge. */
  refuseMerge?: string;
  /** Someone merges something else in the moment the runner merges. */
  masterMovesAtMerge?: boolean;
  labels: string[];
  issues: {
    number: number;
    user: { login: string; type: string };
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
  prs: {
    number: number;
    user?: { login: string; type: string };
    repo?: string;
    title: string;
    body: string;
    head: string;
    draft: boolean;
    state: string;
    merged?: boolean;
  }[];
  reviewComments: {
    id: number;
    pr: number;
    in_reply_to_id?: number;
    body: string;
    path: string;
    line: number | null;
    subject_type: string;
    resolved?: boolean;
    user: { login: string };
  }[];
  merges: { number: number; sha: string }[];
  actions: string[];
};
type Kind =
  | "designer"
  | "architect"
  | "tests"
  | "build"
  | "fix"
  | "code-review"
  | "security"
  | "qa"
  | "merge"
  | "product-owner";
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
  /** Commits the five checks ran on. */
  checked: string[] = [];
  scans: string[] = [];
  /** What the scanners find. */
  reports: Record<string, string> = {
    "gitleaks.json": "[]",
    "status.txt": "gitleaks: ran",
  };
  apps: string[] = [];
  /** For tests that move master once. */
  moved = false;
  /** Runs when an agent starts, to change something meanwhile. */
  during: (kind: string) => void = () => {};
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
        ci: "pass",
        mergeable: true,
        rules: "enforced",
        labels: [
          "bug",
          "enhancement",
          "feature",
          "design",
          "risk:low",
          "risk:medium",
          "risk:high",
          "spec:001",
        ],
        issues: [],
        events: [],
        comments: [],
        prs: [],
        reviewComments: [],
        merges: [],
        actions: [],
      }),
    );
    writeFileSync(
      this.claude,
      JSON.stringify({ turns: [], rounds: {}, always: {} }),
    );
    // `gh` is found by path, so the stand-in gets its settings from a small wrapper.
    const gh = path.join(this.dir, "gh");
    writeFileSync(
      gh,
      `#!/bin/sh\nFAKE_GITHUB='${this.github}' FAKE_ORIGIN='${this.origin}' exec '${process.execPath}' '${HERE}/fake-gh.mjs' "$@"\n`,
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
    mkdirSync(path.join(work, ".github"));
    copyFileSync(path.join(RULES, HUMAN_PATHS), path.join(work, HUMAN_PATHS));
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
      author?: string;
      at?: string;
      ready?: boolean;
    } = {},
  ) {
    const { ready = true } = options;
    const labels = [...(options.labels ?? ["feature", "risk:low"])];
    if (ready) labels.unshift("ready");
    this.changeGh((s) => {
      s.issues.push({
        number,
        user: {
          login: options.author ?? "BoostFlame",
          type: options.author?.endsWith("[bot]") ? "Bot" : "User",
        },
        title: "Add a sum helper",
        body: options.body ?? "- [ ] AC-1 It adds",
        state: "open",
        labels: labels.map((name) => ({ name })),
      });
      if (ready) this.label(s, number, "ready", options.by, options.at);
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

  private script(
    change: (script: {
      turns: Turn[];
      rounds: Partial<Record<Kind, Record<number, Turn>>>;
      always: Partial<Record<Kind, Turn>>;
    }) => void,
  ) {
    const script = JSON.parse(readFileSync(this.claude, "utf8")) as Parameters<
      typeof change
    >[0];
    change(script);
    writeFileSync(this.claude, JSON.stringify(script));
  }
  /** The next answers of the architect and of the developer's first runs, in order. */
  turns(...turns: Turn[]) {
    this.script((s) => s.turns.push(...turns));
  }
  /** What an agent does in one round. Fields that aren't given are filled in as "all fine". */
  round(round: number, kind: Kind, turn: Turn) {
    this.script((s) => (s.rounds[kind] = { ...s.rounds[kind], [round]: turn }));
  }
  /** The same answer every time, for tests that repeat a run. */
  always(turns: Partial<Record<Kind, Turn>>) {
    this.script((s) => Object.assign(s.always, turns));
  }
  allCalls(): { kind: Kind; round: number; args: string[]; prompt: string }[] {
    const file = `${this.claude}.calls`;
    if (!existsSync(file)) return [];
    return readFileSync(file, "utf8")
      .trim()
      .split("\n")
      .map(
        (line) =>
          JSON.parse(line) as {
            kind: Kind;
            round: number;
            args: string[];
            prompt: string;
          },
      );
  }
  /** Runs of the architect and of the developer's first runs. */
  calls() {
    return this.allCalls().filter((c) =>
      ["architect", "tests", "build"].includes(c.kind),
    );
  }
  callsOf(kind: Kind) {
    return this.allCalls().filter((c) => c.kind === kind);
  }
  /** Everything agents got to read, except the rules. */
  inputs(): string {
    const runs = path.join(this.home, "runs");
    return readdirSync(runs, { recursive: true, encoding: "utf8" })
      .filter(
        (f) =>
          /\/input\/.*\.(md|json|diff)$/.test(f) && !f.endsWith("system.md"),
      )
      .map((f) => readFileSync(path.join(runs, f), "utf8"))
      .concat(this.allCalls().map((c) => c.prompt))
      .join("\n");
  }
  /** Threads on the PR, each with its replies. */
  threads() {
    const all = this.gh().reviewComments;
    return all
      .filter((c) => !c.in_reply_to_id)
      .map((c) => ({
        ...c,
        resolved: !!c.resolved,
        replies: all
          .filter((r) => r.in_reply_to_id === c.id)
          .map((r) => r.body),
      }));
  }
  /** Commits straight to a branch on GitHub, as another person would. */
  pushTo(branch: string, files: Record<string, string>): string {
    const work = mkdtempSync(path.join(this.dir, "other-"));
    const git = (...args: string[]) =>
      execFileSync(
        "git",
        [
          "-C",
          work,
          "-c",
          "user.name=t",
          "-c",
          "user.email=t@t.invalid",
          ...args,
        ],
        { stdio: ["ignore", "pipe", "ignore"] },
      )
        .toString()
        .trim();
    execFileSync("git", ["clone", "-q", "-b", branch, this.origin, work]);
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(work, name)), { recursive: true });
      writeFileSync(path.join(work, name), text);
    }
    git("add", "-A");
    git("commit", "-q", "-m", "someone else's work");
    git("push", "-q", "origin", branch);
    return git("rev-parse", "HEAD");
  }
  /** Brings master into a branch by hand. On a conflict the branch's own lines stay. */
  mergeByHand(branch: string): string {
    const work = mkdtempSync(path.join(this.dir, "hand-"));
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", work, ...args], {
        stdio: ["ignore", "pipe", "ignore"],
      })
        .toString()
        .trim();
    execFileSync("git", ["clone", "-q", "-b", branch, this.origin, work]);
    git("config", "user.name", "t");
    git("config", "user.email", "t@t.invalid");
    git("merge", "-q", "-X", "ours", "--no-edit", "origin/master");
    git("push", "-q", "origin", branch);
    return git("rev-parse", "HEAD");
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
        if (job.commands.length === 5) this.checked.push(job.commit);
        return Promise.resolve(this.checks(job));
      },
      scan: (job) => {
        this.scans.push(job.commit);
        return Promise.resolve(this.reports);
      },
      agent: async (job: AgentJob): Promise<AgentRun> => {
        const workspace = mkdtempSync(path.join(this.dir, "workspace-"));
        if (job.app) this.apps.push(job.start);
        this.during(job.kind);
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
        if (!WRITERS.includes(job.kind) || outcome.result.kind !== "answer")
          return { ...outcome, files: null, head: null, screens: [] };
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
          screens: [],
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

/** A 1 × 1 PNG. */
export const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
/** A design with one screenshot. Each version of it needs its own text. */
export const designs = (
  text = "First",
  change: Record<string, unknown> = {},
  issue = 7,
): Turn => {
  const page = `public/designs/${issue}/index.html`;
  const screen = `docs/designs/${issue}/screens/01-${text.toLowerCase()}.png`;
  return {
    write: { [page]: `<h1>${text}</h1>\n`, [screen]: { base64: PNG } },
    commits: [[`docs(#${issue}): design the sum`, [page, screen]]],
    answer: {
      status: "done",
      blocked_reason: null,
      summary: `${text} design.`,
      screens: [{ name: "Home", file: screen }],
      screenshots_checked: 1,
      lowest_contrast: 4.8,
      pr_title: "feat: add sum",
      pr_body: `Closes #${issue}\n\nA design for review.`,
      ...change,
    },
  };
};

/** A PR that merges by itself: plan, tests and code, with every reviewer happy. */
export function goodTicket(
  w: World,
  options: Parameters<World["addIssue"]>[1] = {},
) {
  w.addIssue(7, options);
  w.turns({ answer: plan() }, writesTests, writesCode());
}
export const finding = (change: Record<string, unknown> = {}) => ({
  path: CODE_FILE,
  line: 1,
  severity: "bug",
  title: "It adds wrong",
  body: "Use centavos.",
  ...change,
});
export const elsewhere = (change: Record<string, unknown> = {}) => ({
  title: "The home page is slow",
  detail: "It takes 5 seconds.",
  path: null,
  line: null,
  urgent: false,
  urgent_reason: null,
  ...change,
});
/** A fix run that changes one file, commits it and answers thread T1 as fixed. */
export const fixes = (
  round: number,
  change: Record<string, unknown> = {},
  reply: Record<string, unknown> = {},
): Turn => ({
  write: { [`src/lib/fix-${round}.ts`]: `export const fix = ${round};\n` },
  commits: [[`fix(#7): use centavos ${round}`, [`src/lib/fix-${round}.ts`]]],
  answer: built({
    pr_title: null,
    pr_body: null,
    replies: [
      {
        thread_id: "T1",
        answer: "valid",
        reply: "Fixed it.",
        commit: "{commit}",
        test: "adds",
        evidence: null,
        ...reply,
      },
    ],
    ...change,
  }),
});
export const answersOnly = (reply: Record<string, unknown>): Turn => ({
  answer: built({
    pr_title: null,
    pr_body: null,
    replies: [
      {
        thread_id: "T1",
        answer: "not_valid",
        reply: "It already does.",
        commit: null,
        test: null,
        evidence: "src/lib/sum.ts:1",
        ...reply,
      },
    ],
  }),
});
