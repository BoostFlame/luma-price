import { readFileSync } from "node:fs";
import path from "node:path";

import { FIVE_CHECKS } from "./checks.ts";
import { type AgentKind, agentName, WRITERS } from "./claude.ts";
import { MAX_TRIES } from "./config.ts";
import { promptFor, textOf, ticketFile, writeInput } from "./context.ts";
import { TYPES_FILE } from "./database.ts";
import type { GitHub, Issue } from "./github.ts";
import type { Logger } from "./log.ts";
import {
  readPlaywright,
  readVitest,
  type TestReport,
} from "./planned-tests.ts";
import { clean, type Plan, planComment } from "./render.ts";
import type { Repo } from "./repo.ts";
import {
  type AgentRun,
  type CommandResult,
  type Sandbox,
  TYPES_CHECK,
} from "./sandbox.ts";
import { problems, type Schema } from "./schema.ts";
import type { Reply, Step, Store, Ticket, TicketData } from "./store.ts";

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

export type DeveloperAnswer = {
  status: "done" | "blocked";
  blocked_reason: string | null;
  departures: { plan_part: string; what: string; why: string }[];
  test_changes: { file: string; what: string; why: string }[];
  replies: Reply[];
  pr_title: string | null;
  pr_body: string | null;
  handoff: unknown;
};

/** The ticket's text isn't the one the project owner approved. */
export class TextChanged extends Error {
  readonly text: string;
  readonly byOwner: boolean;
  readonly issue: Pick<Issue, "title" | "body">;
  constructor(
    text: string,
    byOwner: boolean,
    issue: Pick<Issue, "title" | "body">,
  ) {
    super("The ticket's text isn't approved");
    this.text = text;
    this.byOwner = byOwner;
    this.issue = issue;
  }
}

export const tail = (text: string, size = 3000) =>
  text.length > size ? `...${text.slice(-size)}` : text;
/** A failed check for the agent that fixes it. The types need their whole difference, not only its end. */
export const failedCheck = (r: CommandResult) =>
  `The ${r.name} check failed:\n${tail(r.log, r.name === TYPES_CHECK ? 20_000 : undefined)}`;

/** Steps where a change the project owner asks for goes to the designer. */
export const isDesign = (step: Step | undefined): boolean =>
  step === "design" || step === "design_publish" || step === "design_approval";

const TITLES: Record<string, string> = {
  "code-review": "Code review",
  security: "Security",
  qa: "QA",
  merge: "merge",
  "product-owner": "product owner",
};

/** What every step needs: asking the project owner, running agents and running checks. */
export class AgentSteps {
  protected readonly c: Context;
  constructor(context: Context) {
    this.c = context;
  }

  /** Stops the ticket until the project owner acts, and says why on the ticket. */
  askOwner(ticket: Ticket, reason: string, data: TicketData = {}): void {
    const { store, log } = this.c;
    const text = clean(reason, this.c.secrets);
    store.transaction(() => {
      store.post(
        this.key(ticket, "stopped"),
        ticket.issue,
        `## Stopped: the project owner needs to look\n\n${text}\n\n**To continue**: fix the cause, then run \`luma retry ${ticket.issue}\` on the MacBook. Or change the ${isDesign(ticket.step) ? "design" : "plan"} with \`luma changes ${ticket.issue} "what to change"\`.`,
      );
      store.move(ticket, "needs_owner", {
        note: text,
        data: { retryStep: ticket.step, ...data },
      });
    });
    log.say(
      ticket.issue,
      `stopped and waits for the project owner: ${text.split("\n")[0]}`,
    );
  }

  protected key(ticket: Ticket, what: string): string {
    return `${ticket.issue}:${ticket.seq}:${what}`;
  }
  protected runDir(ticket: Ticket, part = ""): string {
    return path.join(
      this.c.home,
      "runs",
      `${ticket.issue}-${ticket.seq}-${ticket.step}${part ? `-${part}` : ""}`,
    );
  }
  /** Sends work back with what to fix. After MAX_TRIES the project owner decides. */
  protected again(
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

  protected async issueFile(
    ticket: Ticket,
  ): Promise<{ issue: Issue; file: string }> {
    const { github, store } = this.c;
    const [issue, comments] = await Promise.all([
      github.issue(ticket.issue),
      github.comments(ticket.issue),
    ]);
    const text = textOf(issue);
    if (store.meta(`text:${ticket.issue}`) !== text)
      throw new TextChanged(text, issue.byOwner, issue);
    store.setMeta(
      `others:${ticket.issue}`,
      String(comments.filter((c) => !c.trusted).length),
    );
    return {
      issue,
      file: ticketFile(issue, comments, store.questions(ticket.issue)),
    };
  }

  protected plan(ticket: Ticket): { plan: Plan; version: number } {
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
  protected planFile(plan: Plan, version: number): string {
    const see = "See the ticket";
    return planComment(
      plan,
      { what_changed: see, why: see, asked_by: see },
      version,
    );
  }
  protected async developerInput(
    ticket: Ticket,
    extra: Record<string, string> = {},
  ): Promise<string[]> {
    const { plan, version } = this.plan(ticket);
    const { file } = await this.issueFile(ticket);
    const files = {
      "ticket.md": file,
      "plan.md": this.planFile(plan, version),
      ...extra,
    };
    writeInput(this.c.rules, this.runDir(ticket), "developer", files);
    return Object.keys(files);
  }

  /** Runs an agent once per step. A saved answer is used again after a restart. */
  protected async agent<T>(
    ticket: Ticket,
    kind: AgentKind,
    schemaName: string,
    prompt: string,
    signal: AbortSignal,
    options: { part?: string; app?: boolean } = {},
  ): Promise<{ answer: T; run: AgentRun } | { problem: string }> {
    const { part = "", app } = options;
    const { store, sandbox, rules, log } = this.c;
    const schema = readFileSync(
      path.join(rules, `local-agents/schemas/${schemaName}.json`),
      "utf8",
    );
    let run = store.finishedRun(ticket, part) as AgentRun | null;
    if (!run) {
      store.startRun(ticket, part);
      log.say(
        ticket.issue,
        `the ${TITLES[kind] ?? agentName(kind)} agent started`,
      );
      const { base = "", start = base, keep = false, head = "" } = ticket.data;
      const reads = kind !== "architect" && !WRITERS.includes(kind);
      run = await sandbox.agent({
        kind,
        issue: ticket.issue,
        dir: this.runDir(ticket, part),
        branch: ticket.data.branch ?? "",
        base,
        start: reads ? head : kind === "build" ? start : base,
        keepCommits: reads || (kind === "build" && keep),
        app,
        schema: JSON.stringify(JSON.parse(schema)),
        prompt,
        signal,
      });
      this.c.at?.("agent finished");
      if (run.used) store.addUsage(ticket.issue, agentName(kind), run.used);
      if (run.result.kind === "limit")
        throw new Paused(run.result.reason, run.result.until, false);
      if (run.result.kind === "sign_in")
        throw new Paused(run.result.reason, null, true);
      if (run.result.kind === "answer") store.finishRun(ticket, run, part);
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

  /** Runs commands once per step. Saved results are used again after a restart. */
  protected async commands(
    ticket: Ticket,
    commit: string,
    list: Parameters<Sandbox["checks"]>[0]["commands"],
    signal: AbortSignal,
  ): Promise<CommandResult[]> {
    const saved = this.c.store.finishedRun(ticket) as CommandResult[] | null;
    if (saved) return saved;
    this.c.store.startRun(ticket);
    const types =
      list === FIVE_CHECKS &&
      (await this.changesTables(ticket.data.head ?? ""));
    const results = await this.c.sandbox.checks({
      issue: ticket.issue,
      dir: this.runDir(ticket),
      branch: ticket.data.branch ?? "",
      commit,
      commands: list,
      types,
      signal,
    });
    this.c.at?.("checks finished");
    this.c.store.finishRun(ticket, results);
    return results;
  }
  /** Only these tickets can make the types file wrong, so no other ticket is sent back for it. */
  private async changesTables(head: string): Promise<boolean> {
    const { repo } = this.c;
    return (await repo.changes(await repo.forkPoint(head), head)).some(
      ({ path: file }) =>
        file.startsWith("supabase/migrations/") || file === TYPES_FILE,
    );
  }
  protected report(results: CommandResult[]): TestReport {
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

  /** Stops the ticket when an agent of this step can't give a usable answer. */
  protected gaveUp(ticket: Ticket): boolean {
    for (const [kind, redo] of Object.entries(ticket.data.redo ?? {}))
      if (redo && redo.tries >= MAX_TRIES) {
        this.askOwner(
          ticket,
          `The ${TITLES[kind]} agent gave ${MAX_TRIES} answers that can't be used. The last problem:\n\n${redo.problem}`,
        );
        return true;
      }
    return false;
  }

  /**
   * Runs an agent that only reads. An answer that can't be used is asked for again, without
   * repeating what others finished in the same step. Null means the step isn't finished yet.
   */
  protected async look<T>(
    ticket: Ticket,
    kind: AgentKind,
    round: number,
    ask: {
      task: string;
      lines: string[];
      files: Record<string, string>;
      app?: boolean;
    },
    check: (answer: T) => string[],
    signal: AbortSignal,
  ): Promise<{ answer: T; run: AgentRun } | null> {
    const { store, rules, log } = this.c;
    const redo = ticket.data.redo?.[kind];
    writeInput(rules, this.runDir(ticket, kind), agentName(kind), ask.files);
    const lines = [
      `Round: ${round}`,
      ...ask.lines,
      ...(redo ? [`Your last answer was refused:\n${redo.problem}`] : []),
    ];
    const result = await this.agent<T>(
      ticket,
      kind,
      kind,
      promptFor(ticket, ask.task, lines, Object.keys(ask.files)),
      signal,
      { part: kind, app: ask.app },
    );
    const wrong = "problem" in result ? [result.problem] : check(result.answer);
    if (!("problem" in result) && !wrong.length) return result;
    const problem = wrong.join("\n");
    store.transaction(() => {
      store.forgetRun(ticket, kind);
      // Read again: another agent of this step may have saved something meanwhile.
      const now = store.ticket(ticket.issue)?.data.redo ?? {};
      store.saveData(ticket, {
        redo: { ...now, [kind]: { tries: (redo?.tries ?? 0) + 1, problem } },
      });
    });
    log.say(
      ticket.issue,
      `the ${TITLES[kind]} agent's answer can't be used, asking again: ${problem.split("\n")[0]}`,
    );
    return null;
  }
}
