import { readFileSync } from "node:fs";
import path from "node:path";

import type { AgentKind } from "./claude.ts";
import { FIVE_CHECKS, newTests } from "./checks.ts";
import { MAX_TRIES } from "./config.ts";
import { promptFor, ticketFile, writeInput } from "./context.ts";
import { must } from "./exec.ts";
import type { GitHub, Issue } from "./github.ts";
import type { Logger } from "./log.ts";
import {
  checkFailing,
  checkPassing,
  isTestFile,
  readPlaywright,
  readVitest,
  type TestReport,
  type WrittenTest,
} from "./planned-tests.ts";
import {
  clean,
  type Plan,
  planComment,
  questionsComment,
  type VersionNote,
} from "./render.ts";
import type { Repo } from "./repo.ts";
import type { AgentRun, CommandResult, Sandbox } from "./sandbox.ts";
import { problems, type Schema } from "./schema.ts";
import type { Step, Store, Ticket, TicketData } from "./store.ts";

export type Context = {
  store: Store;
  github: GitHub;
  repo: Repo;
  sandbox: Sandbox;
  log: Logger;
  /** Folder with the approved code: prompts, schemas and scripts. */
  rules: string;
  home: string;
  secrets: string[];
  /** True once the project owner pressed Ctrl+C. What fails after that isn't a problem. */
  stopping?: () => boolean;
  /** Tests stop the runner here to act out a crash. */
  at?: (point: string) => void;
};

/** Claude can't be used until a time, or until the project owner does something. */
export class Paused extends Error {
  readonly until: number | null;
  readonly needsOwner: boolean;
  constructor(message: string, until: number | null, needsOwner: boolean) {
    super(message);
    this.until = until;
    this.needsOwner = needsOwner;
  }
}

type ArchitectAnswer = {
  status: "ready" | "questions" | "explained";
  questions: {
    number: number;
    question: string;
    options: string[];
    recommendation: string;
    why: string;
  }[];
  version_note: VersionNote | null;
  plan: Plan | null;
};
type TestsAnswer = {
  status: "done" | "blocked";
  blocked_reason: string | null;
  tests: WrittenTest[];
};
type BuildAnswer = {
  status: "done" | "blocked";
  blocked_reason: string | null;
  departures: { plan_part: string; what: string; why: string }[];
  test_changes: { file: string; what: string; why: string }[];
  pr_title: string | null;
  pr_body: string | null;
};

const LEVELS = ["low", "medium", "high"] as const;
const tail = (text: string, size = 3000) =>
  text.length > size ? `...${text.slice(-size)}` : text;

/** Does the next step of one ticket. Each step can be repeated safely after a crash. */
export class Steps {
  private readonly c: Context;
  constructor(context: Context) {
    this.c = context;
  }

  async advance(ticket: Ticket, signal: AbortSignal): Promise<void> {
    if (ticket.step === "architect") return this.architect(ticket, signal);
    if (ticket.step === "tests") return this.tests(ticket, signal);
    if (ticket.step === "verify_tests") return this.verifyTests(ticket, signal);
    if (ticket.step === "build") return this.build(ticket, signal);
    if (ticket.step === "checks") return this.checks(ticket, signal);
    if (ticket.step === "publish") return this.publish(ticket);
  }

  /** Stops the ticket until the project owner acts, and says why on the ticket. */
  askOwner(ticket: Ticket, reason: string, data: TicketData = {}): void {
    const { store, log } = this.c;
    const text = clean(reason, this.c.secrets);
    store.transaction(() => {
      store.post(
        this.key(ticket, "stopped"),
        ticket.issue,
        `## Stopped: the project owner needs to look\n\n${text}\n\n**To continue**: fix the cause, then run \`luma retry ${ticket.issue}\` on the MacBook. Or change the plan with \`luma changes ${ticket.issue} "what to change"\`.`,
      );
      store.move(ticket, "needs_owner", {
        note: text,
        data: { ...data, retryStep: ticket.step },
      });
    });
    log.say(
      ticket.issue,
      `stopped and waits for the project owner: ${text.split("\n")[0]}`,
    );
  }

  private key(ticket: Ticket, what: string): string {
    return `${ticket.issue}:${ticket.seq}:${what}`;
  }
  private runDir(ticket: Ticket): string {
    return path.join(
      this.c.home,
      "runs",
      `${ticket.issue}-${ticket.seq}-${ticket.step}`,
    );
  }
  /** Sends work back with what to fix. After MAX_TRIES the project owner decides. */
  private again(
    ticket: Ticket,
    step: Step,
    problem: string,
    data: TicketData = {},
  ): void {
    const tries = ticket.tries + 1;
    if (tries >= MAX_TRIES)
      return this.askOwner(
        ticket,
        `It didn't work after ${MAX_TRIES} tries. The last problem:\n\n${problem}`,
        data,
      );
    this.c.store.move(ticket, step, { note: problem, tries, data });
    this.c.log.say(
      ticket.issue,
      `goes back to be fixed (try ${tries + 1} of ${MAX_TRIES}): ${problem.split("\n")[0]}`,
    );
  }

  private async issueFile(
    ticket: Ticket,
  ): Promise<{ issue: Issue; file: string }> {
    const { github, store } = this.c;
    const [issue, comments] = await Promise.all([
      github.issue(ticket.issue),
      github.comments(ticket.issue),
    ]);
    return {
      issue,
      file: ticketFile(issue, comments, store.questions(ticket.issue)),
    };
  }

  /** Runs an agent once per step. A saved answer is used again after a restart. */
  private async agent<T>(
    ticket: Ticket,
    kind: AgentKind,
    schemaName: string,
    prompt: string,
    signal: AbortSignal,
  ): Promise<{ answer: T; run: AgentRun } | { problem: string }> {
    const { store, sandbox, rules, log } = this.c;
    const schema = readFileSync(
      path.join(rules, `local-agents/schemas/${schemaName}.json`),
      "utf8",
    );
    let run = store.finishedRun(ticket) as AgentRun | null;
    if (!run) {
      store.startRun(ticket);
      log.say(
        ticket.issue,
        `the ${kind === "architect" ? "architect" : "developer"} agent started (${ticket.step})`,
      );
      const { base = "", start = base, keep = false } = ticket.data;
      run = await sandbox.agent({
        kind,
        issue: ticket.issue,
        dir: this.runDir(ticket),
        branch: ticket.data.branch ?? "",
        base,
        start: kind === "build" ? start : base,
        keepCommits: kind === "build" && keep,
        schema: JSON.stringify(JSON.parse(schema)),
        prompt,
        signal,
      });
      this.c.at?.("agent finished");
      if (run.result.kind === "limit")
        throw new Paused(run.result.reason, run.result.until, false);
      if (run.result.kind === "sign_in")
        throw new Paused(run.result.reason, null, true);
      if (run.result.kind === "answer") store.finishRun(ticket, run);
      // The answer is saved first: work that was already paid for by the plan isn't lost.
      if (run.creditsOn)
        store.setMeta(
          "paused",
          "Claude says usage credits are on, which can cost money. Turn them off at claude.ai under Settings > Usage, then run `luma resume`",
        );
      this.c.at?.("answer saved");
    }
    if (run.result.kind !== "answer")
      return {
        problem: "reason" in run.result ? run.result.reason : "no answer",
      };
    const wrong = problems(JSON.parse(schema) as Schema, run.result.answer);
    if (wrong.length)
      return {
        problem: `The answer doesn't fit its format:\n- ${wrong.slice(0, 10).join("\n- ")}`,
      };
    return { answer: run.result.answer as T, run };
  }

  private async architect(ticket: Ticket, signal: AbortSignal): Promise<void> {
    const { store, repo, rules, log } = this.c;
    const { issue, file } = await this.issueFile(ticket);
    if (issue.state !== "open")
      return store.move(ticket, "stopped", { note: "The ticket was closed" });
    store.setLabels(ticket.issue, issue.title, issue.labels);
    if (
      issue.labels.includes("design") &&
      !issue.labels.includes("design:approved")
    )
      return this.askOwner(
        ticket,
        "This ticket needs a design first, and the designer agent can't run here yet. Add `design:approved` when it has one, or remove `design`.",
      );

    const master = await repo.fetchMaster();
    const script = path.join(
      rules,
      ".claude/skills/branch-and-commit/scripts/branch-name.sh",
    );
    const branch =
      ticket.data.branch ??
      (
        await must("bash", [
          script,
          String(ticket.issue),
          issue.title,
          issue.labels.join(","),
        ])
      ).trim();
    const base = (await repo.fetchBranch(branch)) ?? master;
    store.saveData(ticket, { branch, base });

    const before = store.latestPlan(ticket.issue);
    const files: Record<string, string> = {
      "ticket.md": file,
      ...(before ? { "plan.md": before.body } : {}),
    };
    writeInput(rules, this.runDir(ticket), "architect", files);
    const ask = before
      ? `Write a new version of the plan. The last one is v${before.version}, in plan.md. The reason for a new version:\n${ticket.note}`
      : `Plan this ticket.${ticket.note ? `\nYour last answer was refused:\n${ticket.note}` : ""}`;
    const result = await this.agent<ArchitectAnswer>(
      ticket,
      "architect",
      "architect",
      promptFor(ticket, ask, [], Object.keys(files)),
      signal,
    );
    if ("problem" in result)
      return this.again(
        ticket,
        "architect",
        before
          ? `${ticket.note}\n\nYour last answer was refused:\n${result.problem}`
          : result.problem,
      );
    const { answer } = result;
    const refuse = (problem: string) =>
      this.again(
        ticket,
        "architect",
        before
          ? `${ticket.note}\n\nYour last answer was refused:\n${problem}`
          : problem,
      );

    if (answer.status === "questions") {
      if (!answer.questions.length)
        return refuse("The status is `questions` but there are none.");
      if (answer.plan)
        return refuse("There can't be a plan while questions are open.");
      const safe = answer.questions.map((q) => ({
        number: q.number,
        question: clean(q.question, this.c.secrets),
        options: q.options.map((o) => clean(o, this.c.secrets)),
        recommendation: clean(q.recommendation, this.c.secrets),
        why: clean(q.why, this.c.secrets),
      }));
      store.transaction(() => {
        const round = store.addQuestions(ticket.issue, safe);
        store.post(
          `${ticket.issue}:questions:${round}`,
          ticket.issue,
          questionsComment(store.openQuestions(ticket.issue)),
        );
        store.move(ticket, "answers", { note: ticket.note });
      });
      return log.say(
        ticket.issue,
        `the architect has ${safe.length} question(s) for the project owner`,
      );
    }

    const { plan, version_note: note } = answer;
    if (answer.status !== "ready" || !plan || !note)
      return refuse("A plan and its version note are needed.");
    const missing = [
      ...new Set(issue.body.match(/\bAC-\d+(\.\d+)?\b/g) ?? []),
    ].filter(
      (id) =>
        !plan.tests.some((t) =>
          new RegExp(`\\b${id.replace(".", "\\.")}(?![.\\d])`).test(
            t.criterion,
          ),
        ),
    );
    if (missing.length)
      return refuse(
        `These acceptance criteria have no test in the plan: ${missing.join(", ")}`,
      );
    if (
      plan.tests.some(
        (t) => t.type !== "screenshot" && !(t.file && isTestFile(t.file)),
      )
    )
      return refuse(
        "Every planned test needs a test file, except the screenshot ones.",
      );

    // The ticket's own risk is the lowest it can be.
    const ticketRisk =
      LEVELS.findLast((level) => issue.labels.includes(`risk:${level}`)) ??
      "low";
    if (LEVELS.indexOf(plan.risk.level) < LEVELS.indexOf(ticketRisk))
      plan.risk = {
        level: ticketRisk,
        reason: `The ticket is marked ${ticketRisk}, and a plan can't lower that. ${plan.risk.reason}`,
      };
    const high = plan.risk.level === "high";
    const next = (before?.version ?? 0) + 1;
    const body = clean(planComment(plan, note, next), this.c.secrets);
    if (body.length > 60_000)
      return refuse("The plan is too long for one comment. Shorten it.");
    const how = `\n\n**To approve this version**, run \`luma approve ${ticket.issue} ${next}\` on the MacBook. To change it, run \`luma changes ${ticket.issue} "what to change"\`. Nothing is built until this version is approved.`;
    store.transaction(() => {
      store.addPlan(ticket.issue, plan.risk.level, JSON.stringify(plan));
      store.post(
        `${ticket.issue}:plan:${next}`,
        ticket.issue,
        high ? body + how : body,
      );
      store.move(ticket, high ? "approval" : "tests", {
        data: {
          checkpoint: undefined,
          start: undefined,
          keep: undefined,
          head: undefined,
          written: undefined,
        },
      });
    });
    log.say(
      ticket.issue,
      `plan v${next} is on the ticket (${plan.risk.level} risk)${high ? " and waits for approval" : ""}`,
    );
  }

  private plan(ticket: Ticket): { plan: Plan; version: number } {
    const saved = this.c.store.latestPlan(ticket.issue);
    if (!saved) throw new Error(`Ticket ${ticket.issue} has no plan`);
    // Checked again right before any work, whatever led here.
    if (
      saved.risk === "high" &&
      !this.c.store.isApproved(ticket.issue, saved.version)
    )
      throw new Error(
        `Plan v${saved.version} of ticket ${ticket.issue} isn't approved`,
      );
    return { plan: JSON.parse(saved.body) as Plan, version: saved.version };
  }
  /** The first time an agent is blocked, the architect plans again. The second time, a person decides. */
  private blocked(ticket: Ticket, reason: string | null): void {
    const why = reason ?? "The developer agent gave no reason.";
    if (ticket.data.replanned)
      return this.askOwner(
        ticket,
        `The developer agent is blocked again:\n\n${why}`,
      );
    this.c.store.move(ticket, "architect", {
      note: `The developer agent couldn't follow the plan and stopped: ${why}`,
      data: { replanned: true },
    });
    this.c.log.say(
      ticket.issue,
      "the developer agent is blocked, so the architect looks at the plan again",
    );
  }
  private async developerInput(
    ticket: Ticket,
    extra: Record<string, string> = {},
  ): Promise<string[]> {
    const { plan, version } = this.plan(ticket);
    const { file } = await this.issueFile(ticket);
    const note = {
      what_changed: "See the ticket",
      why: "See the ticket",
      asked_by: "See the ticket",
    };
    const files = {
      "ticket.md": file,
      "plan.md": planComment(plan, note, version),
      ...extra,
    };
    writeInput(this.c.rules, this.runDir(ticket), "developer", files);
    return Object.keys(files);
  }

  private async tests(ticket: Ticket, signal: AbortSignal): Promise<void> {
    const { store, repo } = this.c;
    const files = await this.developerInput(ticket);
    const lines = [
      "The database isn't running here. Tests that need it are skipped for you; the runner runs them with a database.",
      ...(ticket.note
        ? [
            `Your last tests were refused. You start again from the code without them. What to fix:\n${ticket.note}`,
          ]
        : []),
    ];
    const result = await this.agent<TestsAnswer>(
      ticket,
      "tests",
      "developer-tests",
      promptFor(ticket, "This is a **tests** run (phase 1).", lines, files),
      signal,
    );
    if ("problem" in result) return this.again(ticket, "tests", result.problem);
    const { answer, run } = result;
    if (answer.status === "blocked")
      return this.blocked(ticket, answer.blocked_reason);
    if (run.head)
      return this.again(
        ticket,
        "tests",
        "This run must not commit. Leave the tests uncommitted.",
      );
    if (!run.files) return this.again(ticket, "tests", "There were no files.");
    const base = ticket.data.base ?? "";
    const checkpoint = await repo.commitFiles(
      run.files,
      base,
      "Checkpoint: failing tests",
      `${ticket.issue}/checkpoint-${ticket.seq}`,
    );
    store.move(ticket, "verify_tests", {
      tries: ticket.tries,
      data: {
        checkpoint,
        start: checkpoint,
        keep: false,
        written: answer.tests,
      },
    });
  }

  /** Runs commands once per step. Saved results are used again after a restart. */
  private async commands(
    ticket: Ticket,
    commit: string,
    list: Parameters<Sandbox["checks"]>[0]["commands"],
    signal: AbortSignal,
  ): Promise<CommandResult[]> {
    const saved = this.c.store.finishedRun(ticket) as CommandResult[] | null;
    if (saved) return saved;
    this.c.store.startRun(ticket);
    const results = await this.c.sandbox.checks({
      issue: ticket.issue,
      dir: this.runDir(ticket),
      branch: ticket.data.branch ?? "",
      commit,
      commands: list,
      signal,
    });
    this.c.at?.("checks finished");
    this.c.store.finishRun(ticket, results);
    return results;
  }
  private report(results: CommandResult[]): TestReport {
    const all: TestReport = { results: [], broken: [] };
    for (const result of results) {
      if (!result.report) continue;
      const read =
        result.name === "unit"
          ? readVitest(result.report)
          : readPlaywright(result.report);
      all.results.push(...read.results);
      all.broken.push(...read.broken);
    }
    return all;
  }

  private async verifyTests(
    ticket: Ticket,
    signal: AbortSignal,
  ): Promise<void> {
    const { store, repo, log } = this.c;
    const { base = "", checkpoint = "", written = [] } = ticket.data;
    const { plan } = this.plan(ticket);
    const changed = (await repo.changes(base, checkpoint)).map((c) => c.path);
    const files = [...new Set(written.map((t) => t.file))];
    const sources = new Map<string, string>();
    for (const file of files)
      sources.set(file, (await repo.file(checkpoint, file)) ?? "");
    log.say(
      ticket.issue,
      "the runner checks that the new tests fail for the right reason",
    );
    const results = files.length
      ? await this.commands(
          ticket,
          checkpoint,
          newTests(files, base, checkpoint),
          signal,
        )
      : [];
    const silent = results.filter((r) => r.name !== "build" && !r.report);
    const found = [
      ...checkFailing(plan, written, this.report(results), changed, sources),
      ...results
        .filter((r) => r.name === "build" && !r.ok)
        .map(
          (r) =>
            `The app doesn't build even without the new tests:\n${tail(r.log)}`,
        ),
      ...silent.map(
        (r) => `The ${r.name} tests gave no results:\n${tail(r.log)}`,
      ),
    ];
    if (found.length)
      return this.again(ticket, "tests", `- ${found.join("\n- ")}`);
    store.move(ticket, "build");
    log.say(
      ticket.issue,
      `${written.length} new test(s) checked and saved, so the code can be written`,
    );
  }

  private async build(ticket: Ticket, signal: AbortSignal): Promise<void> {
    const { store, repo, log } = this.c;
    const { base = "", checkpoint = "", start = checkpoint } = ticket.data;
    const extra: Record<string, string> = ticket.note
      ? {
          "checks.json": JSON.stringify(
            { commit: start, problems: ticket.note },
            null,
            2,
          ),
        }
      : {};
    const files = await this.developerInput(ticket, extra);
    const lines = [
      `The code starts from commit ${base}. The tests you wrote are in the workspace and the runner has its own copy.`,
      "Save screenshots of visual work in /output/screens.",
      "The database isn't running here. The runner runs the database tests.",
      ...(ticket.note
        ? [
            `Your last build was refused. Your work is still in the workspace. Nothing was pushed, so you may redo your commits with \`git reset --soft ${base}\`. Report every test change since the first copy again, not only new ones. What to fix:\n${ticket.note}`,
          ]
        : []),
    ];
    const result = await this.agent<BuildAnswer>(
      ticket,
      "build",
      "developer",
      promptFor(ticket, "This is a **build** run (phase 2).", lines, files),
      signal,
    );
    if ("problem" in result) return this.again(ticket, "build", result.problem);
    const { answer, run } = result;
    if (answer.status === "blocked")
      return this.blocked(ticket, answer.blocked_reason);
    if (!run.files || !run.head || !(await repo.sameFiles(run.files, run.head)))
      return this.again(
        ticket,
        "build",
        "There are changes that aren't committed. Commit everything with the branch-and-commit rules.",
        run.files ? { start: run.files, keep: false } : {},
      );

    const kept = { start: run.head, keep: true };
    const found = await repo.commitProblems(base, run.head, ticket.issue);
    const changedTests = (await repo.changes(checkpoint, run.head))
      .map((c) => c.path)
      .filter(isTestFile);
    const told = new Map(answer.test_changes.map((c) => [c.file, c]));
    for (const file of changedTests)
      if (!told.has(file))
        found.push(
          `${file} changed after the tests were saved, with no reason in \`test_changes\``,
        );
    if (found.length)
      return this.again(ticket, "build", `- ${found.join("\n- ")}`, kept);

    const notes = [
      ...answer.departures.map(
        (d) => `- **Plan, ${d.plan_part}**: ${d.what} Why: ${d.why}`,
      ),
      ...changedTests.map(
        (file) =>
          `- **Test changed after it was checked**, \`${file}\`: ${told.get(file)?.what} Why: ${told.get(file)?.why}`,
      ),
    ];
    const pr = {
      title: answer.pr_title ?? ticket.data.pr?.title ?? null,
      body: answer.pr_body ?? ticket.data.pr?.body ?? null,
    };
    store.transaction(() => {
      if (notes.length)
        store.post(
          this.key(ticket, "departures"),
          ticket.issue,
          clean(
            `## Changes from the plan\n\nThe developer agent reported these. They still have to be reviewed.\n\n${notes.join("\n")}`,
            this.c.secrets,
          ),
        );
      store.move(ticket, "checks", {
        tries: ticket.tries,
        data: { ...kept, head: run.head ?? undefined, pr },
      });
    });
    log.say(ticket.issue, "the code is written and committed");
  }

  private async checks(ticket: Ticket, signal: AbortSignal): Promise<void> {
    const { store, log } = this.c;
    this.plan(ticket);
    log.say(ticket.issue, "the runner runs the five checks");
    const results = await this.commands(
      ticket,
      ticket.data.head ?? "",
      FIVE_CHECKS,
      signal,
    );
    const failed = results.filter((r) => !r.ok);
    const planned = checkPassing(
      ticket.data.written ?? [],
      this.report(results),
    );
    if (failed.length || planned.length) {
      const problem = [
        ...planned.map((p) => `- ${p}`),
        ...failed.map((r) => `- The ${r.name} check failed:\n${tail(r.log)}`),
      ].join("\n");
      return this.again(ticket, "build", problem);
    }
    store.move(ticket, "publish");
    log.say(ticket.issue, "all five checks passed");
  }

  private async publish(ticket: Ticket): Promise<void> {
    const { store, github, repo, log } = this.c;
    const { branch = "", head = "", pr } = ticket.data;
    const { version } = this.plan(ticket);
    const issue = await github.issue(ticket.issue);
    const label = issue.labels.includes("allow:pipeline")
      ? await github.labelAdded(ticket.issue, "allow:pipeline")
      : null;
    await repo.push(ticket.issue, branch, head, label?.byOwner ?? false);
    this.c.at?.("pushed");
    let url = await github.openPr(branch);
    if (!url) {
      const written = clean(pr?.body ?? "", this.c.secrets).slice(0, 50_000);
      const closes = `Closes #${ticket.issue}`;
      const body = [
        written.includes(closes) ? "" : closes,
        written,
        `## Checked on the MacBook\n\nLint, typecheck, build, unit tests (with the database) and browser tests passed on commit ${head}, run by the runner and not by an agent. Built from Plan v${version} on the ticket.\n\nThis is a draft: Code review, Security and QA haven't looked at it yet.`,
      ];
      const title = clean(pr?.title ?? `feat: ${issue.title}`, this.c.secrets)
        .replace(/\s+/g, " ")
        .slice(0, 70);
      url = await github.createDraftPr(
        branch,
        title,
        body.filter(Boolean).join("\n\n"),
      );
      this.c.at?.("pr created");
    }
    store.transaction(() => {
      store.post(
        this.key(ticket, "pr"),
        ticket.issue,
        `The build is finished and the five checks passed on the MacBook. Draft PR: ${url}`,
      );
      store.move(ticket, "pr_open", { note: url ?? "" });
    });
    log.say(ticket.issue, `draft PR opened: ${url}`);
  }
}
