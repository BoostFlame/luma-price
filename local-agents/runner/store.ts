import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

import type { WrittenTest } from "./planned-tests.ts";
import type { GitHubResult, Reviewer, Risk } from "./rules.ts";

/** Where a ticket is. The last seven wait for a person or are finished. */
export type Step =
  | "design"
  | "design_publish"
  | "architect"
  | "tests"
  | "verify_tests"
  | "build"
  | "checks"
  | "publish"
  | "review"
  | "qa"
  | "triage"
  | "fix"
  | "merge_check"
  | "ask_merge"
  | "github_checks"
  | "merged_result"
  | "merge"
  | "design_approval"
  | "answers"
  | "approval"
  | "needs_owner"
  | "merge_approval"
  | "merged"
  | "stopped";
export const WORKING: readonly Step[] = [
  "design",
  "design_publish",
  "architect",
  "tests",
  "verify_tests",
  "build",
  "checks",
  "publish",
  "review",
  "qa",
  "triage",
  "fix",
  "merge_check",
  "ask_merge",
  "github_checks",
  "merged_result",
  "merge",
];

export type Ticket = {
  issue: number;
  title: string;
  labels: string[];
  readyAt: string;
  step: Step;
  /** Goes up on every move, so a repeated step finds what it already saved. */
  seq: number;
  tries: number;
  /** Why it waits, or what the next agent must fix. */
  note: string;
  data: TicketData;
};
export type TicketData = {
  branch?: string;
  /** What the project owner wants changed in the last design. */
  designRequest?: string;
  /** The project owner approved the design since `ready`. Later starts read the label instead. */
  designApproved?: boolean;
  /** A finished design that isn't on GitHub yet. */
  newDesign?: Omit<Design, "version">;
  base?: string;
  /** Commit holding the failing tests the runner checked. */
  checkpoint?: string;
  /** Where the next build run starts, and whether its commits stay. */
  start?: string;
  keep?: boolean;
  /** The finished commit the checks run on. */
  head?: string;
  written?: WrittenTest[];
  pr?: { title: string | null; body: string | null };
  /** The architect was already asked once to plan again because of a block. */
  replanned?: boolean;
  /** Where `retry` picks up again. */
  retryStep?: Step;
  /** `ready` was added again: the ticket's text is compared before anything else runs. */
  readText?: boolean;
  /** Read-only agents that gave an unusable answer in this step: how often, and why. */
  redo?: Partial<Record<string, { tries: number; problem: string }>>;

  prNumber?: number;
  prUrl?: string;
  /** The commit on GitHub. A fix starts here and never rewrites it. */
  pushed?: string;
  /** The commit the five checks passed on. */
  checked?: string;
  round?: number;
  /** The loop stops after this round. Each change the project owner asks for adds one. */
  limit?: number;
  /** What came before a triage, to know where to go on. */
  stage?: "review" | "qa" | "publish";
  risk?: Risk;
  riskReasons?: string[];
  /** The last commit each reviewer looked at, and what it said. */
  looked?: Partial<Record<Reviewer, string>>;
  said?: Partial<Record<Reviewer, string>>;
  untested?: string[];
  departures?: { plan_part: string; what: string; why: string }[];
  testChanges?: { file: string; what: string; why: string }[];
  handoff?: unknown;
  replies?: Reply[];
  /** Why the project owner is asked. */
  reasons?: string[];
  card?: MergeCard;
  /** Since when the PR is ready and GitHub's checks are awaited. */
  ready?: { commit: string; at: number };
  github?: GitHubResult;
  /** The merged result being tested, and the master and commit it last passed with. */
  testing?: { master: string; head: string; commit: string };
  tested?: { master: string; head: string };
  /** The exact ticket text the project owner has to read before work goes on. */
  textToAccept?: string;
  /** That text itself, so the project owner can read exactly what its code stands for. */
  textToRead?: { title: string; body: string };
  /** The merge of master that is being pushed, so a restart knows it as the runner's own. */
  adding?: { head: string; commit: string; master: string };
  /** Master was added before the reviewers looked, so the round doesn't go up. */
  sameRound?: boolean;
  /** The database tests in the last full check: how many ran in each file, and how many were skipped. */
  /** The runner compared the database types file with the real tables, and it matched. */
  typesChecked?: boolean;
  databaseTests?: { file: string; passed: number; skipped: number }[];
  /** What QA found last, for a look at only what master changed. */
  qaResults?: unknown;
  /** A change the project owner asked for on the PR. */
  request?: string;
};
export type Design = {
  version: number;
  commit: string;
  /** Folder in `runs/` that holds its screenshots. */
  run: string;
  summary: string;
  screens: { name: string; file: string }[];
  lowestContrast: number | null;
};
export type Reply = {
  thread_id: string;
  answer: "valid" | "not_valid" | "not_this_ticket";
  reply: string;
  commit: string | null;
  test: string | null;
  evidence: string | null;
};
export type MergeCard = {
  commit: string;
  doubts: string[];
  what_changed: string;
  conclusions: { code_review: string; security: string; qa: string };
};
/** One finding and what was said about it. `sorting`: the product owner agent decides where it belongs. */
export type Thread = {
  id: string;
  /** Names it on GitHub. Never used twice, even when the ticket starts again. */
  key: string;
  round: number;
  raised_by: Reviewer;
  severity: "bug" | "rule" | "vuln" | "suggestion";
  title: string;
  body: string;
  path: string | null;
  line: number | null;
  status: "open" | "resolved" | "sorting";
  /**
   * About code that is already in master and could hurt the app now. The repository is public,
   * so the details stay on this Mac, for the project owner.
   */
  private: boolean;
  tracked_in: number | null;
  /** The reviewer still has to check the developer's answer. */
  needs_check: boolean;
  urgent: string | null;
  replies: { by: string; round: number; text: string }[];
};
export type InboxEvent = {
  id: number;
  key: string;
  type: string;
  issue: number | null;
  payload: Record<string, unknown>;
};
export type Question = {
  round: number;
  number: number;
  question: string;
  options: string[];
  recommendation: string;
  why: string;
  answer: string | null;
};
/** Something to do on GitHub. `issue` is the number of the ticket or the PR. */
export type OutboxRow = {
  key: string;
  issue: number;
  body: string;
  kind:
    "comment" | "label" | "ready" | "thread" | "reply" | "resolve" | "reopen";
  /** For a new thread its place, for the others the key of their thread. */
  extra: {
    label?: string;
    commit?: string;
    path?: string;
    line?: number | null;
    thread?: string;
  };
};

const SCHEMA = `
create table if not exists meta (name text primary key, value text not null);
create table if not exists events (
  id integer primary key, key text not null unique, type text not null, issue integer,
  payload text not null, created_at text not null, handled_at text, result text);
create table if not exists timers (name text primary key, due integer not null, reason text not null);
create table if not exists tickets (
  issue integer primary key, title text not null, labels text not null, ready_at text not null,
  step text not null, seq integer not null default 1, tries integer not null default 0,
  note text not null default '', data text not null default '{}');
create table if not exists questions (
  issue integer, round integer, number integer, question text not null, options text not null,
  recommendation text not null, why text not null, answer text, primary key (issue, round, number));
create table if not exists plans (
  issue integer, version integer, risk text not null, body text not null, created_at text not null,
  primary key (issue, version));
create table if not exists designs (
  issue integer, version integer, design text not null, created_at text not null,
  primary key (issue, version));
create table if not exists approvals (
  issue integer, version integer, approved_at text not null, primary key (issue, version));
create table if not exists merge_approvals (
  issue integer, sha text, reasons text not null, approved_at text not null, primary key (issue, sha));
create table if not exists threads (
  issue integer, number integer, thread text not null, urgent_seen integer not null default 0,
  primary key (issue, number));
create table if not exists runs (
  issue integer, seq integer, part text not null, status text not null, started_at text not null,
  finished_at text, outcome text, primary key (issue, seq, part));
create table if not exists outbox (
  key text primary key, issue integer not null, body text not null, created_at text not null, sent_at text,
  kind text not null default 'comment', extra text not null default '{}');
create table if not exists usage (
  issue integer not null, agent text not null, tokens integer not null, ms integer not null, at text not null);
create table if not exists told (key text primary key, at text not null);
`;

type Row = Record<string, SQLInputValue>;

export class Store {
  readonly db: DatabaseSync;
  readonly now: () => number;

  constructor(dir: string, now: () => number = Date.now) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path.join(dir, "state.db"));
    this.now = now;
    // full: a finished step survives a power cut. The commands write while the runner works.
    this.db.exec(
      "pragma journal_mode = wal; pragma synchronous = full; pragma busy_timeout = 5000;",
    );
    this.upgrade();
    this.db.exec(SCHEMA);
  }

  /** Brings a database from the runner's first half up to date. */
  private upgrade() {
    const columns = (table: string) =>
      this.all(`pragma table_info(${table})`).map((c) => String(c.name));
    // Saved runs only spare a repeat after a crash, so old ones can go.
    if (columns("runs").includes("step")) this.db.exec("drop table runs");
    const outbox = columns("outbox");
    if (outbox.length && !outbox.includes("kind"))
      this.db.exec(
        "alter table outbox add column kind text not null default 'comment'; alter table outbox add column extra text not null default '{}'",
      );
  }

  close() {
    this.db.close();
  }

  private stamp() {
    return new Date(this.now()).toISOString();
  }
  private all(sql: string, ...args: SQLInputValue[]) {
    return this.db.prepare(sql).all(...args) as Row[];
  }
  private get(sql: string, ...args: SQLInputValue[]) {
    return this.db.prepare(sql).get(...args) as Row | undefined;
  }
  private run(sql: string, ...args: SQLInputValue[]) {
    return Number(this.db.prepare(sql).run(...args).changes);
  }

  /** Everything inside is saved together or not at all. */
  transaction<T>(work: () => T): T {
    this.db.exec("begin immediate");
    try {
      const result = work();
      this.db.exec("commit");
      return result;
    } catch (error) {
      this.db.exec("rollback");
      throw error;
    }
  }

  meta(name: string): string | null {
    return (this.get("select value from meta where name = ?", name)?.value ??
      null) as string | null;
  }
  setMeta(name: string, value: string | null) {
    if (value === null) this.run("delete from meta where name = ?", name);
    else
      this.run(
        "insert into meta values (?, ?) on conflict (name) do update set value = excluded.value",
        name,
        value,
      );
  }

  /** Saves an event once. A second one with the same key is ignored (returns false). */
  addEvent(
    key: string,
    type: string,
    issue: number | null,
    payload: Record<string, unknown> = {},
  ): boolean {
    return (
      this.run(
        "insert or ignore into events (key, type, issue, payload, created_at) values (?, ?, ?, ?, ?)",
        key,
        type,
        issue,
        JSON.stringify(payload),
        this.stamp(),
      ) > 0
    );
  }
  openEvents(type?: string, issue?: number): InboxEvent[] {
    return this.all("select * from events where handled_at is null order by id")
      .map((row) => ({
        id: Number(row.id),
        key: String(row.key),
        type: String(row.type),
        issue: row.issue === null ? null : Number(row.issue),
        payload: JSON.parse(String(row.payload)) as Record<string, unknown>,
      }))
      .filter(
        (e) => (!type || e.type === type) && (!issue || e.issue === issue),
      );
  }
  closeEvent(id: number, result: string) {
    this.run(
      "update events set handled_at = ?, result = ? where id = ?",
      this.stamp(),
      result,
      id,
    );
  }
  hasEvent(key: string): boolean {
    return !!this.get("select 1 as yes from events where key = ?", key);
  }
  eventResult(key: string): string | null {
    return (this.get("select result from events where key = ?", key)?.result ??
      null) as string | null;
  }

  setTimer(name: string, due: number, reason: string) {
    this.run(
      "insert into timers values (?, ?, ?) on conflict (name) do update set due = excluded.due, reason = excluded.reason",
      name,
      due,
      reason,
    );
  }
  timer(name: string): { due: number; reason: string } | null {
    const row = this.get("select * from timers where name = ?", name);
    return row ? { due: Number(row.due), reason: String(row.reason) } : null;
  }
  clearTimer(name: string) {
    this.run("delete from timers where name = ?", name);
  }

  addTicket(issue: number, title: string, labels: string[], readyAt: string) {
    this.run(
      "insert or ignore into tickets (issue, title, labels, ready_at, step) values (?, ?, ?, ?, 'architect')",
      issue,
      title,
      JSON.stringify(labels),
      readyAt,
    );
  }
  tickets(): Ticket[] {
    return this.all("select * from tickets order by ready_at, issue").map(
      (row) => ({
        issue: Number(row.issue),
        title: String(row.title),
        labels: JSON.parse(String(row.labels)) as string[],
        readyAt: String(row.ready_at),
        step: String(row.step) as Step,
        seq: Number(row.seq),
        tries: Number(row.tries),
        note: String(row.note),
        data: JSON.parse(String(row.data)) as TicketData,
      }),
    );
  }
  ticket(issue: number): Ticket | null {
    return this.tickets().find((t) => t.issue === issue) ?? null;
  }
  /** Moves a ticket on. Tries start again unless the same step is repeated. */
  move(
    ticket: Ticket,
    step: Step,
    change: { note?: string; tries?: number; data?: TicketData } = {},
  ) {
    this.run(
      "update tickets set step = ?, seq = seq + 1, tries = ?, note = ?, data = ? where issue = ?",
      step,
      change.tries ?? 0,
      change.note ?? "",
      JSON.stringify({ ...ticket.data, redo: undefined, ...change.data }),
      ticket.issue,
    );
  }
  /** Starts a ticket from the beginning. Its plans and answers are kept. */
  restart(issue: number, readyAt: string) {
    this.run("delete from questions where issue = ? and answer is null", issue);
    this.run("delete from threads where issue = ?", issue);
    this.run("delete from merge_approvals where issue = ?", issue);
    this.run(
      "update tickets set step = 'architect', seq = seq + 1, tries = 0, note = '', data = '{}', ready_at = ? where issue = ?",
      readyAt,
      issue,
    );
  }
  saveData(ticket: Ticket, data: TicketData) {
    Object.assign(ticket.data, data);
    this.run(
      "update tickets set data = ? where issue = ?",
      JSON.stringify(ticket.data),
      ticket.issue,
    );
  }
  setLabels(issue: number, title: string, labels: string[]) {
    this.run(
      "update tickets set title = ?, labels = ? where issue = ?",
      title,
      JSON.stringify(labels),
      issue,
    );
  }

  addQuestions(issue: number, questions: Omit<Question, "round" | "answer">[]) {
    const round = this.questions(issue).at(-1)?.round ?? 0;
    questions.forEach((q, index) =>
      this.run(
        "insert into questions values (?, ?, ?, ?, ?, ?, ?, null)",
        issue,
        round + 1,
        index + 1,
        q.question,
        JSON.stringify(q.options),
        q.recommendation,
        q.why,
      ),
    );
    return round + 1;
  }
  questions(issue: number): Question[] {
    return this.all(
      "select * from questions where issue = ? order by round, number",
      issue,
    ).map((row) => ({
      round: Number(row.round),
      number: Number(row.number),
      question: String(row.question),
      options: JSON.parse(String(row.options)) as string[],
      recommendation: String(row.recommendation),
      why: String(row.why),
      answer: row.answer as string | null,
    }));
  }
  openQuestions(issue: number): Question[] {
    return this.questions(issue).filter((q) => q.answer === null);
  }
  answer(issue: number, question: Question, answer: string) {
    this.run(
      "update questions set answer = ? where issue = ? and round = ? and number = ?",
      answer,
      issue,
      question.round,
      question.number,
    );
  }

  /** Versions go on after a ticket starts again, so a number never means two designs. */
  addDesign(issue: number, design: Omit<Design, "version">): number {
    const version = (this.latestDesign(issue)?.version ?? 0) + 1;
    this.run(
      "insert into designs values (?, ?, ?, ?)",
      issue,
      version,
      JSON.stringify(design),
      this.stamp(),
    );
    return version;
  }
  /** Every version, newest first. */
  designs(issue: number): Design[] {
    return this.all(
      "select version, design from designs where issue = ? order by version desc",
      issue,
    ).map((row) => ({
      ...(JSON.parse(String(row.design)) as Omit<Design, "version">),
      version: Number(row.version),
    }));
  }
  latestDesign(issue: number): Design | null {
    return this.designs(issue)[0] ?? null;
  }

  addPlan(issue: number, risk: string, body: string): number {
    const version = this.latestPlan(issue)?.version ?? 0;
    this.run(
      "insert into plans values (?, ?, ?, ?, ?)",
      issue,
      version + 1,
      risk,
      body,
      this.stamp(),
    );
    return version + 1;
  }
  latestPlan(
    issue: number,
  ): { version: number; risk: string; body: string } | null {
    const row = this.get(
      "select * from plans where issue = ? order by version desc limit 1",
      issue,
    );
    return row
      ? {
          version: Number(row.version),
          risk: String(row.risk),
          body: String(row.body),
        }
      : null;
  }
  /** Every version, newest first. */
  plans(issue: number): { version: number; body: string; at: string }[] {
    return this.all(
      "select version, body, created_at from plans where issue = ? order by version desc",
      issue,
    ).map((row) => ({
      version: Number(row.version),
      body: String(row.body),
      at: String(row.created_at),
    }));
  }
  approve(issue: number, version: number) {
    this.run(
      "insert or ignore into approvals values (?, ?, ?)",
      issue,
      version,
      this.stamp(),
    );
  }
  isApproved(issue: number, version: number): boolean {
    return !!this.get(
      "select 1 as yes from approvals where issue = ? and version = ?",
      issue,
      version,
    );
  }

  /** The project owner approved merging this exact commit, for these reasons. */
  approveMerge(issue: number, sha: string, reasons: string[]) {
    this.run(
      "insert into merge_approvals values (?, ?, ?, ?) on conflict (issue, sha) do update set reasons = excluded.reasons",
      issue,
      sha,
      JSON.stringify([
        ...new Set([...this.approvedReasons(issue, sha), ...reasons]),
      ]),
      this.stamp(),
    );
  }
  approvedReasons(issue: number, sha: string): string[] {
    const row = this.get(
      "select reasons from merge_approvals where issue = ? and sha = ?",
      issue,
      sha,
    );
    return row ? (JSON.parse(String(row.reasons)) as string[]) : [];
  }
  /** The last commit the project owner approved for merging. */
  lastApproved(issue: number): string | null {
    const row = this.get(
      "select sha from merge_approvals where issue = ? order by rowid desc limit 1",
      issue,
    );
    return row ? String(row.sha) : null;
  }

  threads(issue: number): Thread[] {
    return this.all(
      "select thread from threads where issue = ? order by number",
      issue,
    ).map((row) => JSON.parse(String(row.thread)) as Thread);
  }
  addThread(issue: number, thread: Omit<Thread, "id">): Thread {
    const number = Number(
      this.get(
        "select coalesce(max(number), 0) + 1 as next from threads where issue = ?",
        issue,
      )?.next,
    );
    const made = { ...thread, id: `T${number}` };
    this.run(
      "insert into threads (issue, number, thread) values (?, ?, ?)",
      issue,
      number,
      JSON.stringify(made),
    );
    return made;
  }
  saveThread(issue: number, thread: Thread) {
    this.run(
      "update threads set thread = ? where issue = ? and number = ?",
      JSON.stringify(thread),
      issue,
      Number(thread.id.slice(1)),
    );
  }
  /** Urgent findings of every ticket that the project owner hasn't marked as seen. */
  urgent(): { issue: number; thread: Thread }[] {
    return this.all(
      "select issue, thread from threads where urgent_seen = 0 order by issue, number",
    )
      .map((row) => ({
        issue: Number(row.issue),
        thread: JSON.parse(String(row.thread)) as Thread,
      }))
      .filter((row) => row.thread.private || row.thread.urgent !== null);
  }
  /** Marks all of a ticket's urgent findings, or only the ones that were shown. */
  markSeen(issue: number, ids?: string[]): number {
    const seen = this.urgent().filter(
      (row) => row.issue === issue && (!ids || ids.includes(row.thread.id)),
    );
    for (const { thread } of seen)
      this.run(
        "update threads set urgent_seen = 1 where issue = ? and number = ?",
        issue,
        Number(thread.id.slice(1)),
      );
    return seen.length;
  }

  /** What an agent's run took from the Claude plan. */
  addUsage(issue: number, agent: string, used: { tokens: number; ms: number }) {
    this.run(
      "insert into usage values (?, ?, ?, ?, ?)",
      issue,
      agent,
      used.tokens,
      used.ms,
      this.stamp(),
    );
  }
  usage(issue: number): { agent: string; tokens: number; ms: number }[] {
    return this.all(
      "select agent, sum(tokens) as tokens, sum(ms) as ms from usage where issue = ? group by agent order by min(rowid)",
      issue,
    ).map((row) => ({
      agent: String(row.agent),
      tokens: Number(row.tokens),
      ms: Number(row.ms),
    }));
  }

  /** True the first time only, also after a restart. */
  tellOnce(key: string): boolean {
    return (
      this.run("insert or ignore into told values (?, ?)", key, this.stamp()) >
      0
    );
  }

  /** `part` tells apart the runs of one step, such as two reviewers at the same time. */
  startRun(ticket: Ticket, part = "") {
    this.run(
      "insert into runs (issue, seq, part, status, started_at) values (?, ?, ?, 'running', ?) on conflict (issue, seq, part) do update set status = 'running', started_at = excluded.started_at",
      ticket.issue,
      ticket.seq,
      part,
      this.stamp(),
    );
  }
  finishRun(ticket: Ticket, outcome: unknown, part = "") {
    this.run(
      "update runs set status = 'finished', finished_at = ?, outcome = ? where issue = ? and seq = ? and part = ?",
      this.stamp(),
      JSON.stringify(outcome),
      ticket.issue,
      ticket.seq,
      part,
    );
  }
  finishedRun(ticket: Ticket, part = ""): unknown {
    const row = this.get(
      "select outcome from runs where issue = ? and seq = ? and part = ? and status = 'finished'",
      ticket.issue,
      ticket.seq,
      part,
    );
    return row ? (JSON.parse(String(row.outcome)) as unknown) : null;
  }
  forgetRun(ticket: Ticket, part: string) {
    this.run(
      "delete from runs where issue = ? and seq = ? and part = ?",
      ticket.issue,
      ticket.seq,
      part,
    );
  }

  /** Queues something for GitHub. The key makes sure the same one is never queued twice. */
  post(
    key: string,
    issue: number,
    body: string,
    kind: OutboxRow["kind"] = "comment",
    extra: OutboxRow["extra"] = {},
  ) {
    this.run(
      "insert or ignore into outbox (key, issue, body, created_at, kind, extra) values (?, ?, ?, ?, ?, ?)",
      key,
      issue,
      body,
      this.stamp(),
      kind,
      JSON.stringify(extra),
    );
  }
  unsent(): OutboxRow[] {
    return this.all(
      "select key, issue, body, kind, extra from outbox where sent_at is null order by rowid",
    ).map(
      (row) =>
        ({
          ...row,
          extra: JSON.parse(String(row.extra)) as OutboxRow["extra"],
        }) as OutboxRow,
    );
  }
  markSent(key: string) {
    this.run("update outbox set sent_at = ? where key = ?", this.stamp(), key);
  }
}
