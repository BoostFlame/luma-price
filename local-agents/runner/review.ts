import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import {
  AgentSteps,
  type DeveloperAnswer,
  failedCheck,
  tail,
} from "./agents.ts";
import { FIVE_CHECKS } from "./checks.ts";
import { CHECKS_EVERY_MS, CHECKS_LIMIT_MS } from "./config.ts";
import { promptFor } from "./context.ts";
import type { PullRequest } from "./github.ts";
import { checkPassing, isTestFile } from "./planned-tests.ts";
import {
  approvalCard,
  checkedComment,
  clean,
  reviewComment,
  threadBody,
  triageComment,
} from "./render.ts";
import {
  CHECK_NAMES,
  CHECKS_BLOCKED,
  githubChecks,
  highest,
  type MergeFacts,
  mergeRules,
  needsHuman,
  newestRuns,
  type Reviewer,
  REVIEWER_NAMES,
  type Risk,
  RISKS,
} from "./rules.ts";
import type { MergeCard, Reply, Thread, Ticket, TicketData } from "./store.ts";

type Elsewhere = {
  title: string;
  detail: string;
  path: string | null;
  line: number | null;
  urgent: boolean;
  urgent_reason: string | null;
};
type Finding = {
  path: string | null;
  line: number | null;
  severity: "bug" | "rule" | "vuln" | "suggestion";
  title: string;
  body: string;
};
export type ReviewAnswer = {
  reply_checks: {
    thread_id: string;
    result: "holds" | "does_not_hold";
    reason: string;
  }[];
  maybe_elsewhere: Elsewhere[];
  summary: string;
  /** Code review and Security. */
  risk?: Risk;
  risk_reason?: string;
  findings?: Finding[];
  /** Code review only. */
  test_change_checks?: {
    file: string;
    result: "accepted" | "rejected";
    reason: string;
  }[];
  /** Security only. */
  scanners?: { name: string; ran: boolean }[];
  dismissed?: { result: string; reason: string }[];
  /** QA only. */
  results?: {
    criterion: string;
    status: "pass" | "fail" | "not_tested";
    note: string;
    screenshot: string | null;
  }[];
  bugs?: {
    title: string;
    steps: string[];
    expected: string;
    actual: string;
    screenshot: string | null;
    path: string | null;
    line: number | null;
  }[];
};
export type TriageAnswer = {
  decisions: {
    finding_ids: string[];
    answer: "belongs_here" | "duplicate" | "new_ticket" | "not_a_problem";
    reason: string;
    thread_reply: string;
    urgent: boolean;
    urgent_reason: string | null;
    duplicate_of: number | null;
    ticket: {
      title: string;
      type: string;
      risk: Risk;
      risk_reason: string;
      spec: string | null;
      design: boolean;
      body: string;
    } | null;
  }[];
  summary: string;
};
type MergeAnswer = {
  decision: "no_doubt" | "ask_owner";
  commit: string;
  reasons: { reason: string; evidence: string }[];
  what_changed: string;
  agent_conclusions: MergeCard["conclusions"];
};

const json = (value: unknown) => JSON.stringify(value, null, 2);
const short = (commit: string) => commit.slice(0, 7);
const HUMAN_PATHS = ".github/human-review-paths.txt";

/** Everything after the PR is open: the reviews, the fixes, the merge rules and the merge. */
export class ReviewSteps extends AgentSteps {
  protected async review(ticket: Ticket, signal: AbortSignal): Promise<void> {
    if (this.gaveUp(ticket)) return;
    // A restart in the middle of adding master: finish that first.
    if (ticket.data.adding)
      return this.addMaster(ticket, ticket.step === "review");
    if (ticket.step === "review") return this.reviewers(ticket, signal);
    if (ticket.step === "qa") return this.qa(ticket, signal);
    if (ticket.step === "triage") return this.triage(ticket, signal);
    if (ticket.step === "fix") return this.fix(ticket, signal);
    if (ticket.step === "merge_check") return this.mergeCheck(ticket, signal);
    if (ticket.step === "ask_merge") return this.beforeAsking(ticket);
    if (ticket.step === "github_checks") return this.githubChecks(ticket);
    if (ticket.step === "merged_result")
      return this.mergedResult(ticket, signal);
    if (ticket.step === "merge") return this.merge(ticket);
  }

  // ---- What the agents get to read

  private threadsFile(ticket: Ticket): string {
    return json(
      this.c.store
        .threads(ticket.issue)
        .filter((t) => !t.private)
        .map((t) => ({
          thread_id: t.id,
          raised_by: t.raised_by,
          round: t.round,
          severity: t.severity,
          finding: `${t.title}\n${t.body}`,
          path: t.path,
          line: t.line,
          replies: t.replies,
          status: t.status === "resolved" ? "resolved" : "open",
          tracked_in: t.tracked_in,
          needs_check: t.needs_check,
        })),
    );
  }
  private async inputFor(ticket: Ticket): Promise<Record<string, string>> {
    const {
      departures = [],
      testChanges = [],
      checkpoint = "",
      head = "",
    } = ticket.data;
    const { plan, version } = this.plan(ticket);
    const { file } = await this.issueFile(ticket);
    return {
      "ticket.md": file,
      "plan.md": this.planFile(plan, version),
      "threads.json": this.threadsFile(ticket),
      "departures.json": json({ departures, test_changes: testChanges }),
      "test-changes.diff": await this.c.repo.diff(
        checkpoint,
        head,
        testChanges.map((c) => c.file),
      ),
      "checks.json": json({
        commit: ticket.data.checked,
        results: CHECK_NAMES.map((name) => ({
          name,
          passed: ticket.data.checked === head,
        })),
        database_tests: ticket.data.databaseTests ?? [],
        database_types: ticket.data.typesChecked
          ? "match the real tables"
          : "not compared",
      }),
    };
  }
  /** Threads whose answer this reviewer still has to check. */
  private toCheck(ticket: Ticket, by: Reviewer): Thread[] {
    return this.c.store
      .threads(ticket.issue)
      .filter((t) => t.raised_by === by && t.needs_check);
  }
  private repliesProblems(
    ticket: Ticket,
    by: Reviewer,
    answer: ReviewAnswer,
  ): string[] {
    const wanted = this.toCheck(ticket, by).map((t) => t.id);
    const given = answer.reply_checks.map((c) => c.thread_id);
    return [
      ...wanted
        .filter((id) => given.filter((g) => g === id).length !== 1)
        .map((id) => `\`reply_checks\` needs exactly one entry for ${id}`),
      ...given
        .filter((id) => !wanted.includes(id))
        .map(
          (id) =>
            `\`reply_checks\` has ${id}, which isn't a thread of yours with an answer to check`,
        ),
    ];
  }

  /** The scanners' reports on the finished commit. Each commit is scanned once. */
  protected async scan(
    ticket: Ticket,
    signal: AbortSignal,
  ): Promise<Record<string, string>> {
    const { base = "", head = "", branch = "" } = ticket.data;
    const folder = path.join(this.c.home, "scans");
    const file = path.join(folder, `${ticket.issue}-${head}.json`);
    if (existsSync(file))
      return JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
    this.c.log.say(ticket.issue, "the security scanners run");
    const scan = await this.c.sandbox.scan({
      dir: this.runDir(ticket, "scan"),
      branch,
      base,
      commit: head,
      signal,
    });
    this.c.at?.("scan finished");
    mkdirSync(folder, { recursive: true });
    // Renamed at the end, so a crash never leaves half a report.
    writeFileSync(`${file}.new`, JSON.stringify(scan));
    renameSync(`${file}.new`, file);
    return scan;
  }

  /**
   * Everything pushed is public at once and forever, so secrets are looked for before.
   * Null when there are none.
   */
  protected async leaks(
    ticket: Ticket,
    signal: AbortSignal,
  ): Promise<{ ran: boolean; found: string } | null> {
    const scan = await this.scan(ticket, signal);
    if (!scan["status.txt"]?.includes("gitleaks: ran"))
      return { ran: false, found: "" };
    const leaks = JSON.parse(scan["gitleaks.json"] ?? "[]") as {
      File: string;
      StartLine: number;
      RuleID: string;
    }[];
    if (!leaks.length) return null;
    return {
      ran: true,
      found: `Nothing was pushed, because these look like secrets:\n${leaks.map((l) => `- ${l.File}:${l.StartLine} (${l.RuleID})`).join("\n")}\nTake them out of every new commit, not only the last one. If one isn't a real secret, say so with status \`blocked\`.`,
    };
  }

  // ---- Code review and Security, at the same time and on the same commit

  private async reviewers(ticket: Ticket, signal: AbortSignal): Promise<void> {
    const { store } = this.c;
    // Not once a reviewer has finished: its answer would be lost.
    if (
      !ticket.data.redo &&
      !store.finishedRun(ticket, "code-review") &&
      !store.finishedRun(ticket, "security") &&
      (await this.behind(ticket))
    )
      return this.addMaster(ticket, true);
    const { head = "", round = 1, testChanges = [], looked = {} } = ticket.data;
    const news = {
      "code-review": await this.sinceLastLook(ticket, "code-review"),
      security: await this.sinceLastLook(ticket, "security"),
      qa: [],
    };
    const scan = await this.scan(ticket, signal);
    const files = await this.inputFor(ticket);
    const risk = await this.risk(ticket);
    const lines = (by: Reviewer) => [
      ...news[by],
      `Commit to review: ${head}`,
      `Risk: ${risk}`,
      `Last commit you looked at (<last-commit>): ${looked[by] ?? "none, this is your first look"}`,
      `Answers to check in \`reply_checks\`: ${
        this.toCheck(ticket, by)
          .map((t) => t.id)
          .join(", ") || "none"
      }`,
    ];
    const scans = Object.fromEntries(
      Object.entries(scan).map(([name, text]) => [`scan/${name}`, text]),
    );
    const both = await Promise.allSettled([
      this.look<ReviewAnswer>(
        ticket,
        "code-review",
        round,
        {
          task: "Review this pull request.",
          lines: lines("code-review"),
          files,
        },
        (answer) => [
          ...this.repliesProblems(ticket, "code-review", answer),
          ...testChanges
            .filter(
              (c) =>
                !answer.test_change_checks?.some(
                  (check) => check.file === c.file,
                ),
            )
            .map((c) => `\`test_change_checks\` needs an entry for ${c.file}`),
        ],
        signal,
      ),
      this.look<ReviewAnswer>(
        ticket,
        "security",
        round,
        {
          task: "Check the security of this pull request.",
          lines: lines("security"),
          files: { ...files, ...scans },
        },
        (answer) => this.repliesProblems(ticket, "security", answer),
        signal,
      ),
    ]);
    // Both have ended here, so nothing of this step is still running.
    for (const one of both) if (one.status === "rejected") throw one.reason;
    const [code, security] = both.map((one) =>
      one.status === "fulfilled" ? one.value : null,
    );
    if (!code || !security) return;
    const place = await this.placer(ticket);
    store.transaction(() => {
      const data: TicketData = {
        ...this.record(ticket, "code-review", code.answer, place),
        stage: "review",
      };
      Object.assign(ticket.data, data);
      Object.assign(
        ticket.data,
        this.record(ticket, "security", security.answer, place),
      );
      this.next(ticket);
    });
  }

  // ---- QA, in the built app

  private async qa(ticket: Ticket, signal: AbortSignal): Promise<void> {
    const { store } = this.c;
    const { head = "", round = 1, looked = {}, handoff } = ticket.data;
    const files = await this.inputFor(ticket);
    const { issue } = await this.issueFile(ticket);
    const criteria = [...new Set(issue.body.match(/\bAC-\d+\b/g) ?? [])];
    const news = await this.sinceLastLook(ticket, "qa");
    if (looked.qa && (await this.c.repo.onlyMasterAdded(looked.qa, head))) {
      files["last-results.json"] = json(ticket.data.qaResults ?? []);
      news.push(
        "Your last results are in last-results.json. Test again what the merge can affect. For any other criterion that has a result, repeat it and say in the note that it wasn't tested again. Never repeat `not_tested`: try those criteria now with the tools you have today, because they may be new.",
      );
    }
    const result = await this.look<ReviewAnswer>(
      ticket,
      "qa",
      round,
      {
        task: "Test this pull request in the running app.",
        app: true,
        files,
        lines: [
          `Commit to test: ${head}`,
          ...news,
          "The app: http://localhost:3000 (Spanish) and http://localhost:3000/en (English)",
          "Emails the app sends arrive only in a local inbox: http://localhost:54324",
          "Folder for screenshots: /output/screens. The browser saves there by itself when you give a file name such as `ac-1.png`.",
          `Last commit you looked at (<last-commit>): ${looked.qa ?? "none, this is your first look"}`,
          `Answers to check in \`reply_checks\`: ${
            this.toCheck(ticket, "qa")
              .map((t) => t.id)
              .join(", ") || "none"
          }`,
          `The developer's handoff note (read it only after you made your own list):\n${json(handoff ?? "none")}`,
        ],
      },
      (answer) => {
        const { results = [], bugs = [] } = answer;
        return [
          ...this.repliesProblems(ticket, "qa", answer),
          ...criteria
            .filter(
              (id) =>
                !results.some((r) => r.criterion.match(/AC-\d+/)?.[0] === id),
            )
            .map((id) => `\`results\` needs an entry for ${id}`),
          ...(results.length ? [] : ["`results` is empty"]),
          ...(results.some((r) => r.status === "fail") &&
          !bugs.length &&
          !answer.reply_checks.some((c) => c.result === "does_not_hold")
            ? ["A criterion failed, but `bugs` is empty"]
            : []),
        ];
      },
      signal,
    );
    if (!result) return;
    const place = await this.placer(ticket);
    store.transaction(() => {
      const untested = (result.answer.results ?? [])
        .filter((r) => r.status === "not_tested")
        .map((r) => `${r.criterion}: ${r.note}`);
      Object.assign(
        ticket.data,
        {
          stage: "qa",
          untested,
          qaResults: result.answer.results,
        } satisfies TicketData,
        this.record(ticket, "qa", result.answer, place),
      );
      this.next(ticket);
    });
  }

  // ---- Saving and posting what a reviewer said

  /** Finds where a finding goes on the PR. GitHub only takes lines that the PR shows. */
  private async placer(
    ticket: Ticket,
  ): Promise<
    (
      path: string | null,
      line: number | null,
    ) => { path: string; line: number | null; inPr: boolean }
  > {
    const { base = "", head = "" } = ticket.data;
    const changed = (await this.c.repo.changes(base, head))
      .filter((c) => c.status !== "D")
      .map((c) => c.path);
    const lines = new Map<string, Set<number>>();
    for (const file of changed)
      lines.set(file, await this.c.repo.shownLines(base, head, file));
    const anywhere =
      changed.find((f) => !isTestFile(f)) ?? changed[0] ?? "README.md";
    return (path, line) => {
      const shown = path === null ? undefined : lines.get(path);
      if (path === null || !shown)
        return { path: anywhere, line: null, inPr: path === null };
      return {
        path,
        line: line !== null && shown.has(line) ? line : null,
        inPr: true,
      };
    };
  }

  private record(
    ticket: Ticket,
    by: Reviewer,
    answer: ReviewAnswer,
    place: Awaited<ReturnType<ReviewSteps["placer"]>>,
  ): TicketData {
    const { store, log, secrets } = this.c;
    const { head = "", prNumber = 0, round = 1 } = ticket.data;
    const name = REVIEWER_NAMES[by];
    const mine = new Map(this.toCheck(ticket, by).map((t) => [t.id, t]));
    for (const check of answer.reply_checks) {
      const thread = mine.get(check.thread_id);
      if (!thread) continue;
      thread.needs_check = false;
      if (check.result === "does_not_hold") {
        thread.status = "open";
        this.say(
          ticket,
          thread,
          name,
          `**${name} looked again, and this isn't solved.** ${check.reason}`,
          check.reason,
        );
        store.post(
          `${thread.key}:reopen:${ticket.seq}`,
          prNumber,
          "",
          "reopen",
          { thread: thread.key },
        );
      }
      store.saveThread(ticket.issue, thread);
    }

    const bugs = (answer.bugs ?? []).map((b): Finding => ({
      severity: "bug",
      title: b.title,
      path: b.path,
      line: b.line,
      body: [
        b.steps.map((s, i) => `${i + 1}. ${s}`).join("\n"),
        `**Expected**: ${b.expected}\n**What happened**: ${b.actual}`,
        b.screenshot
          ? `Screenshot on the MacBook: ${b.screenshot}, in the folder \`runs/${ticket.issue}-${ticket.seq}-${ticket.step}-${by}/screens\``
          : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    }));
    const rejected = (answer.test_change_checks ?? [])
      .filter((c) => c.result === "rejected")
      .map((c): Finding => ({
        severity: "rule",
        title: "This test change isn't accepted",
        body: c.reason,
        path: c.file,
        line: null,
      }));
    const all = [...(answer.findings ?? []), ...rejected, ...bugs];
    // Ideas go back only in round 1. Later they are listed and don't hold anything up.
    const late = all.filter((f) => f.severity === "suggestion" && round > 1);
    // Details of a hole in code that is already in use never go on a public page. That is
    // anything Security finds outside this PR, and anything urgent.
    const hide = (finding: Finding, elsewhere?: Elsewhere) =>
      elsewhere
        ? by === "security" || elsewhere.urgent
        : finding.severity === "vuln" && !place(finding.path, null).inPr;
    const start = (finding: Finding, elsewhere?: Elsewhere) => {
      const hidden = hide(finding, elsewhere);
      const count = store.threads(ticket.issue).length + 1;
      const thread = store.addThread(ticket.issue, {
        ...finding,
        key: `${ticket.issue}:${ticket.seq}:thread:${count}`,
        round,
        raised_by: by,
        status: hidden ? "resolved" : elsewhere ? "sorting" : "open",
        private: hidden,
        tracked_in: null,
        needs_check: false,
        urgent: elsewhere?.urgent
          ? (elsewhere.urgent_reason ?? "Marked as urgent")
          : null,
        replies: [],
      });
      if (hidden) {
        log.say(
          ticket.issue,
          `PRIVATE finding by ${name}, read it with luma status: ${thread.title}`,
        );
        return thread;
      }
      const { path, line } = place(finding.path, finding.line);
      const at = { path, line };
      store.post(
        thread.key,
        prNumber,
        clean(threadBody(thread, name, at, !!elsewhere), secrets),
        "thread",
        { commit: head, ...at },
      );
      if (thread.urgent)
        log.say(ticket.issue, `URGENT, found by ${name}: ${thread.title}`);
      return thread;
    };
    const saved = all.filter((f) => !late.includes(f)).map((f) => start(f));
    const moved = answer.maybe_elsewhere.map((e) =>
      start(
        {
          severity: "bug",
          title: e.title,
          body: e.detail,
          path: e.path,
          line: e.line,
        },
        e,
      ),
    );
    const started = saved.filter((s) => !s.private);
    const elsewhere = moved.filter((m) => !m.private);
    const hidden =
      saved.length + moved.length - started.length - elsewhere.length;
    store.post(
      this.key(ticket, by),
      prNumber,
      clean(
        reviewComment(name, round, head, answer, {
          started,
          elsewhere,
          late,
          hidden,
        }),
        secrets,
      ),
    );
    log.say(
      ticket.issue,
      `${name}, round ${round}: ${started.length ? `${started.length} finding(s)` : "no findings"}${answer.reply_checks.some((c) => c.result === "does_not_hold") ? ", and an answer that doesn't hold" : ""}`,
    );

    const raised =
      answer.risk &&
      RISKS.indexOf(answer.risk) > RISKS.indexOf(ticket.data.risk ?? "low");
    return {
      looked: { ...ticket.data.looked, [by]: head },
      said: {
        ...ticket.data.said,
        [by]: hidden
          ? "Has a private finding for the project owner."
          : answer.summary,
      },
      ...(raised
        ? {
            risk: answer.risk,
            riskReasons: [
              ...(ticket.data.riskReasons ?? []),
              `${name} says ${answer.risk}: ${answer.risk_reason}`,
            ],
          }
        : {}),
    };
  }
  /** Adds one message to a thread, here and on GitHub. */
  private say(
    ticket: Ticket,
    thread: Thread,
    by: string,
    text: string,
    plain = text,
  ): void {
    thread.replies.push({ by, round: ticket.data.round ?? 1, text: plain });
    this.c.store.post(
      `${thread.key}:reply:${thread.replies.length}`,
      ticket.data.prNumber ?? 0,
      clean(text, this.c.secrets),
      "reply",
      { thread: thread.key },
    );
  }
  private resolve(ticket: Ticket, thread: Thread): void {
    thread.status = "resolved";
    this.c.store.post(
      `${thread.key}:resolve:${thread.replies.length}`,
      ticket.data.prNumber ?? 0,
      "",
      "resolve",
      { thread: thread.key },
    );
  }

  /** The step after a review, QA or triage. The order: sort, then fix, then go on. */
  private next(ticket: Ticket): void {
    const { store } = this.c;
    const { round = 1, limit = round, stage, head } = ticket.data;
    const threads = store.threads(ticket.issue);
    if (threads.some((t) => t.status === "sorting"))
      return store.move(ticket, "triage");
    if (stage === "publish") return store.move(ticket, "review");
    if (!threads.some((t) => t.status === "open"))
      return store.move(ticket, stage === "review" ? "qa" : "merge_check");
    if (round < limit)
      return store.move(ticket, "fix", { data: { start: head, keep: true } });
    const open = threads.filter((t) => t.status === "open").map((t) => t.id);
    store.move(ticket, "ask_merge", {
      data: { reasons: [`Findings are still open: ${open.join(", ")}`] },
    });
  }

  // ---- Master moved

  /** GitHub refuses a PR that lacks something of master, when its rules say so. */
  private async behind(ticket: Ticket): Promise<boolean> {
    const master = await this.c.repo.fetchMaster();
    return (
      !(await this.c.repo.isAncestor(master, ticket.data.head ?? "")) &&
      (await this.c.github.masterRules()).upToDate
    );
  }
  /**
   * Brings today's master into the ticket's branch, as a merge commit made by the runner. It is
   * a new commit, so the checks and the reviewers look again.
   */
  private async addMaster(ticket: Ticket, sameRound = false): Promise<void> {
    const { store, repo, github, log } = this.c;
    const {
      head = "",
      branch = "",
      prNumber = 0,
      round = 1,
      limit = round,
    } = ticket.data;
    let adding = ticket.data.adding;
    const onGitHub = await repo.fetchBranch(branch);
    if (onGitHub !== head && onGitHub !== adding?.commit)
      return this.adopt(ticket);
    if (!adding) {
      const master = await repo.fetchMaster();
      const commit = await repo.addMaster(master, head);
      if (!commit)
        return this.askOwner(
          ticket,
          "The PR has a conflict with today's master. Bring master into the branch, then try again.",
        );
      adding = { head, commit, master };
      // Saved before the push: after a restart it must not look like someone else's commit.
      store.saveData(ticket, { adding });
    }
    if (onGitHub !== adding.commit) {
      const pr = await github.pr(prNumber);
      // GitHub's own checks run only at the end.
      if (pr.open && !pr.draft) await github.toDraft(pr.id);
      await repo.push(ticket.issue, branch, adding.commit, false);
      this.c.at?.("master added");
    }
    store.move(ticket, "checks", {
      data: {
        base: adding.master,
        head: adding.commit,
        pushed: adding.commit,
        start: adding.commit,
        keep: true,
        // Master must not use up a round of fixes.
        limit: sameRound ? limit : limit + 1,
        sameRound,
        adding: undefined,
        card: undefined,
        ready: undefined,
        tested: undefined,
      },
    });
    log.say(
      ticket.issue,
      "master has changed, so it was added to the ticket's branch and everything is checked again",
    );
  }
  /** Tells a reviewer when there is nothing new from the ticket itself. */
  private async sinceLastLook(ticket: Ticket, by: Reviewer): Promise<string[]> {
    const { head = "", looked = {} } = ticket.data;
    const last = looked[by];
    if (!last || !(await this.c.repo.isAncestor(last, head))) return [];
    const { updates, work } = await this.c.repo.ownCommits(last, head);
    if (updates.length && work.length)
      return [
        `The runner also added master to the branch since your last look. Master's changes aren't the ticket's: see only the ticket's new commits with \`git log -p --first-parent ${last}..HEAD\`.`,
      ];
    return updates.length
      ? [
          `Since your last look, only master was added to the branch, by the runner. Don't review master's own changes. Judge only whether the ticket's changes, \`git diff origin/master...HEAD\`, still work and are still safe together with them.`,
        ]
      : [];
  }

  // ---- Triage: findings that may belong to another ticket

  private async triage(ticket: Ticket, signal: AbortSignal): Promise<void> {
    const { store, github, log } = this.c;
    const { round = 1, prNumber = 0, prUrl = "" } = ticket.data;
    const sorting = store
      .threads(ticket.issue)
      .filter((t) => t.status === "sorting");
    const tickets = await github.tickets();
    const known = new Set(tickets.map((t) => t.number));
    const findings = sorting.map((t) => ({
      finding_id: t.id,
      raised_by: t.raised_by,
      finding: `${t.title}\n${t.body}`,
      path: t.path,
      line: t.line,
      urgent: t.urgent !== null,
      urgent_reason: t.urgent,
      developer_reply:
        t.replies.findLast((r) => r.by === "The developer agent")?.text ?? null,
    }));
    const { plan, version } = this.plan(ticket);
    const { file } = await this.issueFile(ticket);
    const result = await this.look<TriageAnswer>(
      ticket,
      "product-owner",
      round,
      {
        task: "This is a **triage** run. Settle the findings in findings.json.",
        lines: [],
        files: {
          "ticket.md": file,
          "plan.md": this.planFile(plan, version),
          "findings.json": json(findings),
          "tickets.json": json(
            tickets.map(({ number, title, state, labels, body }) => ({
              number,
              title,
              state,
              labels,
              body,
            })),
          ),
        },
      },
      ({ decisions }) => {
        const given = decisions.flatMap((d) => d.finding_ids);
        return [
          ...sorting
            .filter((t) => given.filter((id) => id === t.id).length !== 1)
            .map((t) => `${t.id} needs exactly one decision`),
          ...given
            .filter((id) => !sorting.some((t) => t.id === id))
            .map((id) => `${id} isn't in findings.json`),
          ...decisions
            .filter(
              (d) =>
                d.answer === "duplicate" &&
                (!d.duplicate_of ||
                  !known.has(d.duplicate_of) ||
                  d.duplicate_of === ticket.issue),
            )
            .map(
              (d) =>
                `\`duplicate_of\` ${d.duplicate_of} isn't another ticket in tickets.json`,
            ),
          ...decisions
            .filter((d) => d.answer === "new_ticket" && !d.ticket)
            .map((d) => `${d.finding_ids.join(", ")} needs a \`ticket\``),
        ];
      },
      signal,
    );
    if (!result) return;
    const { decisions, summary } = result.answer;
    // A hole that is already in master gets no public ticket: the project owner sees it first.
    const quiet = new Set(
      decisions
        .filter(
          (d) =>
            (d.answer === "new_ticket" || d.answer === "duplicate") &&
            (d.urgent ||
              sorting.some(
                (t) => d.finding_ids.includes(t.id) && t.severity === "vuln",
              )),
        )
        .map((d) => decisions.indexOf(d)),
    );
    // New tickets first: each is found again by its hidden key after a restart.
    const tracked = new Map<number, number>();
    for (const [
      index,
      { answer, ticket: made, duplicate_of },
    ] of decisions.entries()) {
      if (quiet.has(index)) continue;
      if (answer === "duplicate" && duplicate_of)
        tracked.set(index, duplicate_of);
      if (answer !== "new_ticket" || !made) continue;
      const labels = [
        made.type,
        `risk:${made.risk}`,
        made.spec,
        made.design ? "design" : null,
      ].filter((l) => l !== null);
      const body = clean(
        `${made.body}\n\n---\nFound while working on ${prUrl}. Risk: ${made.risk}. ${made.risk_reason}`,
        this.c.secrets,
      );
      tracked.set(
        index,
        await github.createTicket(
          this.key(ticket, `ticket:${index}`),
          clean(made.title, this.c.secrets).slice(0, 200),
          body,
          labels,
        ),
      );
      this.c.at?.("ticket created");
    }
    store.transaction(() => {
      const threads = new Map(sorting.map((t) => [t.id, t]));
      for (const [index, decision] of decisions.entries()) {
        const number = tracked.get(index);
        for (const id of decision.finding_ids) {
          const thread = threads.get(id);
          if (!thread) continue;
          if (decision.urgent)
            thread.urgent ??= decision.urgent_reason ?? decision.reason;
          if (quiet.has(index)) {
            thread.private = true;
            this.say(
              ticket,
              thread,
              "The product owner agent",
              "Not part of this ticket. The project owner looks at it first.",
            );
          } else if (number) {
            thread.tracked_in = number;
            this.say(
              ticket,
              thread,
              "The product owner agent",
              `Tracked in ticket #${number}, not fixed here. ${decision.reason}`,
            );
          } else
            this.say(
              ticket,
              thread,
              "The product owner agent",
              decision.thread_reply,
            );
          if (decision.answer === "belongs_here") thread.status = "open";
          else this.resolve(ticket, thread);
          store.saveThread(ticket.issue, thread);
        }
        if (decision.answer === "duplicate" && number)
          store.post(
            this.key(ticket, `duplicate:${index}`),
            number,
            clean(
              `This was found again while working on ${prUrl}: ${decision.finding_ids.map((id) => threads.get(id)?.title).join("; ")}`,
              this.c.secrets,
            ),
          );
      }
      store.post(
        this.key(ticket, "triage"),
        ticket.issue,
        clean(
          triageComment(
            decisions.map((d, i) =>
              quiet.has(i) ? { ...d, reason: "Kept private" } : d,
            ),
            tracked,
            new Map(
              sorting.map((t) => [
                t.id,
                threads.get(t.id)?.private
                  ? "A finding for the project owner"
                  : t.title,
              ]),
            ),
            quiet.size ? "Some findings are kept private." : summary,
            prNumber,
          ),
          this.c.secrets,
        ),
      );
      this.next(ticket);
    });
    log.say(
      ticket.issue,
      `${sorting.length} finding(s) sorted by the product owner agent`,
    );
  }

  // ---- Fixes

  private async fix(ticket: Ticket, signal: AbortSignal): Promise<void> {
    const { store, repo, log } = this.c;
    const {
      base = "",
      pushed = "",
      start = pushed,
      checkpoint = "",
      request,
      testChanges = [],
      departures = [],
    } = ticket.data;
    const open = store.threads(ticket.issue).filter((t) => t.status === "open");
    const round = (ticket.data.round ?? 1) + 1;
    const files = await this.developerInput(ticket, {
      "threads.json": this.threadsFile(ticket),
      ...(ticket.note
        ? { "checks.json": json({ commit: start, problems: ticket.note }) }
        : {}),
    });
    const lines = [
      `Round: ${round}`,
      `The ticket's code starts from commit ${base}. The PR on GitHub ends in ${pushed}: never rewrite that commit or older ones, add new commits after it.`,
      `Threads to answer in \`replies\`: ${open.map((t) => t.id).join(", ") || "none"}`,
      "The database isn't running here. The runner runs the database tests.",
      ...(request
        ? [`The project owner asked for this change:\n${request}`]
        : []),
      ...(ticket.note
        ? [
            start === pushed
              ? `The PR's newest commit has problems, maybe since master was added to it. What to fix:\n${ticket.note}`
              : `Your last fix was refused. Your commits after ${short(pushed)} are still in the workspace and were not pushed, so you may redo them with \`git reset --soft ${pushed}\`. Answer every thread again. What to fix:\n${ticket.note}`,
          ]
        : []),
    ];
    const result = await this.agent<DeveloperAnswer>(
      ticket,
      "build",
      "developer",
      promptFor(ticket, "This is a **fix** run.", lines, files),
      signal,
    );
    if ("problem" in result) return this.again(ticket, "fix", result.problem);
    const { answer, run } = result;
    if (answer.status === "blocked")
      return this.askOwner(
        ticket,
        `The developer agent is blocked:\n\n${answer.blocked_reason ?? "It gave no reason."}`,
      );
    const head = run.head ?? start;
    const kept = { start: head, keep: true };
    if (!run.files || !(await repo.sameFiles(run.files, head)))
      return this.again(
        ticket,
        "fix",
        "There were changes that weren't committed, and they are gone now. Commit everything with the branch-and-commit rules.",
        kept,
      );

    const found = await repo.commitProblems(pushed, head, ticket.issue);
    // Commits that don't build on the PR can't be kept: the next try starts from the PR again.
    if (!(await repo.isAncestor(pushed, head)))
      return this.again(ticket, "fix", `- ${found.join("\n- ")}`, {
        start: pushed,
        keep: true,
      });
    const added = await repo.commitsBetween(pushed, head);
    found.push(...this.answerProblems(open, answer.replies, added));
    if (
      added.length &&
      !request &&
      !ticket.note &&
      !answer.replies.some((r) => r.answer === "valid")
    )
      found.push(
        "There are new commits, but no thread is answered as `valid`. Fix only what the threads ask for",
      );
    if (!added.length && request)
      found.push(
        "The project owner asked for a change, but there is no new commit",
      );
    const told = new Map(
      [...testChanges, ...answer.test_changes].map((c) => [c.file, c]),
    );
    const now = new Set(answer.test_changes.map((c) => c.file));
    for (const { path } of await repo.changes(pushed, head)) {
      if (!isTestFile(path) || now.has(path)) continue;
      // A test that is new in this fix has no earlier copy to compare with.
      if (
        (await repo.file(checkpoint, path)) !== null ||
        (await repo.file(pushed, path)) !== null
      )
        found.push(`${path} changed, with no reason in \`test_changes\``);
    }
    if (found.length)
      return this.again(ticket, "fix", `- ${found.join("\n- ")}`, kept);

    const data: TicketData = {
      ...kept,
      head,
      replies: answer.replies,
      departures: [...departures, ...answer.departures],
      testChanges: [...told.values()],
      handoff: answer.handoff,
      pr: {
        title: answer.pr_title ?? ticket.data.pr?.title ?? null,
        body: answer.pr_body ?? ticket.data.pr?.body ?? null,
      },
    };
    // Without new code the five checks already passed on this commit.
    store.move(ticket, added.length ? "checks" : "publish", {
      tries: ticket.tries,
      data,
    });
    log.say(
      ticket.issue,
      added.length
        ? "the findings are answered and the fixes are committed"
        : "the findings are answered, with no new code",
    );
  }
  private answerProblems(
    open: Thread[],
    replies: Reply[],
    added: string[],
  ): string[] {
    const found: string[] = [];
    for (const { id } of open)
      if (replies.filter((r) => r.thread_id === id).length !== 1)
        found.push(`${id} needs exactly one answer in \`replies\``);
    for (const reply of replies) {
      const { thread_id: id, answer, commit, test, evidence } = reply;
      if (!open.some((t) => t.id === id))
        found.push(`${id} isn't an open thread`);
      if (answer !== "valid") {
        if (!evidence?.trim())
          found.push(`${id} is answered \`${answer}\` without \`evidence\``);
        continue;
      }
      if (
        !commit ||
        commit.length < 7 ||
        !added.some((c) => c.startsWith(commit))
      )
        found.push(
          `${id} is answered as fixed, but its commit ${commit ?? "(none)"} isn't one of the new commits`,
        );
      if (!test?.trim() && !evidence?.trim())
        found.push(`${id} is answered as fixed without a test or evidence`);
    }
    return found;
  }
  /** Posts the developer agent's answers in their threads, once the code they talk about is on GitHub. */
  protected postReplies(
    ticket: Ticket,
    prNumber: number,
    replies: Reply[],
    round: number,
  ): void {
    const threads = new Map(
      this.c.store.threads(ticket.issue).map((t) => [t.id, t]),
    );
    const at = { ...ticket, data: { ...ticket.data, prNumber, round } };
    const names = {
      valid: "Fixed",
      not_valid: "Not valid",
      not_this_ticket: "Not part of this ticket",
    };
    for (const reply of replies) {
      const thread = threads.get(reply.thread_id);
      if (!thread) continue;
      const proof = [
        reply.commit && reply.answer === "valid"
          ? `Commit: ${reply.commit}`
          : "",
        reply.test ? `Test: ${reply.test}` : "",
        reply.evidence ? `Evidence: ${reply.evidence}` : "",
      ].filter(Boolean);
      const full = [
        `**${names[reply.answer]}.** ${reply.reply}`,
        ...proof,
      ].join("\n\n");
      this.say(
        at,
        thread,
        "The developer agent",
        // Saying where an old hole is would tell everyone how to use it.
        reply.answer === "not_this_ticket" && thread.severity === "vuln"
          ? `**${names.not_this_ticket}.**`
          : full,
        full,
      );
      if (reply.answer === "not_this_ticket") thread.status = "sorting";
      else {
        thread.needs_check = true;
        this.resolve(at, thread);
      }
      this.c.store.saveThread(ticket.issue, thread);
    }
  }

  // ---- The merge

  private async risk(ticket: Ticket): Promise<Risk> {
    const { labels } = await this.c.github.issue(ticket.issue);
    const { plan } = this.plan(ticket);
    return highest(
      plan.risk.level,
      ticket.data.risk ?? "low",
      ...RISKS.filter((r) => labels.includes(`risk:${r}`)),
    );
  }
  /** Everything the merge rules look at, read again each time. */
  private async facts(
    ticket: Ticket,
    pr: PullRequest,
    github: MergeFacts["github"],
  ): Promise<MergeFacts> {
    const { store, repo, github: gh } = this.c;
    const {
      head = "",
      checked,
      looked = {},
      untested = [],
      card,
      tested,
      prNumber = 0,
    } = ticket.data;
    const master = await repo.fetchMaster();
    const enforced = await gh.masterRules();
    const unresolved = await gh.unresolved(prNumber);
    const last = store.lastApproved(ticket.issue);
    const issue = await gh.issue(ticket.issue);
    const changed = (await repo.changes(await repo.forkPoint(head), head)).map(
      (c) => c.path,
    );
    // The list comes from the approved code, so a PR can't take itself off it.
    const human = needsHuman(
      (await repo.file(master, HUMAN_PATHS)) ?? "",
      changed,
    );
    const threads = store.threads(ticket.issue);
    const open = threads.filter((t) => t.status !== "resolved");
    const passed = (r: Reviewer) =>
      looked[r] === head &&
      !threads.some(
        (t) => t.raised_by === r && (t.status !== "resolved" || t.needs_check),
      )
        ? r === "qa" && untested.length
          ? "partly"
          : "passed"
        : "no";
    const mine = card?.commit === head ? card : undefined;
    return {
      commit: head,
      pr: {
        ours: pr.ours,
        open: pr.open,
        draft: pr.draft,
        head: pr.head,
        conflict: pr.mergeable === false,
      },
      checkedCommit: checked,
      github,
      mergedResultTested: tested?.master === master && tested.head === head,
      checksRequired: enforced.checks,
      behind: enforced.upToDate && !(await repo.isAncestor(master, head)),
      strangersThreads: enforced.threads ? unresolved.strangers : [],
      approvedBefore:
        last && last !== head
          ? {
              commit: last,
              onlyMaster: await repo.onlyMasterAdded(last, head),
            }
          : null,
      risk: await this.risk(ticket),
      humanLabel: [...issue.labels, ...pr.labels].includes(
        "needs-human-review",
      ),
      humanFiles: human,
      reviewers: {
        "code-review": passed("code-review"),
        security: passed("security"),
        qa: passed("qa"),
      },
      openThreads: open.map((t) => t.id),
      unresolvedOnGitHub: unresolved.mine,
      unseen: store.urgent().filter((u) => u.issue === ticket.issue).length,
      untested,
      doubts: mine?.doubts ?? [],
      mergeAgentCommit: mine?.commit,
    };
  }

  private async mergeCheck(ticket: Ticket, signal: AbortSignal): Promise<void> {
    const { store, github, repo } = this.c;
    const {
      base = "",
      head = "",
      round = 1,
      prNumber = 0,
      said = {},
      riskReasons = [],
      departures = [],
    } = ticket.data;
    const pr = await github.pr(prNumber);
    if (pr.head !== head) return this.adopt(ticket);
    if (
      !ticket.data.redo &&
      !store.finishedRun(ticket, "merge") &&
      (await this.behind(ticket))
    )
      return this.addMaster(ticket);
    const before = await this.facts(ticket, pr, "pending");
    const files = await this.inputFor(ticket);
    const result = await this.look<MergeAnswer>(
      ticket,
      "merge",
      round,
      {
        task: "Look for a reason to ask the project owner before this pull request merges.",
        lines: [`Commit to merge: ${head}`],
        files: {
          ...files,
          "pr.json": json({
            commit: head,
            risk: before.risk,
            risk_reasons: riskReasons,
            changed_files: (await repo.changes(base, head)).map((c) => c.path),
            conclusions: said,
            looked_at: ticket.data.looked,
            untested: before.untested,
            departures: departures.length,
            fixed_rules_ask_because: mergeRules(before).ask,
          }),
        },
      },
      (answer) => [
        ...(answer.commit === head
          ? []
          : [`\`commit\` must be the commit to merge, ${head}`]),
        ...(answer.decision === "ask_owner" && !answer.reasons.length
          ? ["`ask_owner` needs a reason"]
          : []),
      ],
      signal,
    );
    if (!result) return;
    const { answer } = result;
    // A reason counts even when the agent says it has no doubt.
    const card: MergeCard = {
      commit: head,
      doubts: answer.reasons.map((r) => `${r.reason} (${r.evidence})`),
      what_changed: answer.what_changed,
      conclusions: answer.agent_conclusions,
    };
    const { ask } = mergeRules({ ...before, doubts: card.doubts });
    store.move(
      ticket,
      this.unapproved(ticket, ask).length ? "ask_merge" : "github_checks",
      { data: { card, reasons: ask, ready: undefined } },
    );
  }
  /** An approval counts for one commit, so nobody is asked about one that can't merge anymore. */
  private async beforeAsking(ticket: Ticket): Promise<void> {
    const { github, store } = this.c;
    const { head, prNumber = 0, reasons = [] } = ticket.data;
    if ((await github.pr(prNumber)).head !== head) return this.adopt(ticket);
    if (await this.behind(ticket)) return this.addMaster(ticket);
    const risk = await this.risk(ticket);
    store.transaction(() => this.askMerge(ticket, reasons, risk));
  }
  private unapproved(ticket: Ticket, ask: string[]): string[] {
    const approved = this.c.store.approvedReasons(
      ticket.issue,
      ticket.data.head ?? "",
    );
    return ask.filter((reason) => !approved.includes(reason));
  }
  /** Waits for the project owner, with everything they need to decide on the ticket. */
  private askMerge(
    ticket: Ticket,
    reasons: string[],
    risk = ticket.data.risk,
  ): void {
    const { store, log } = this.c;
    const open = store.threads(ticket.issue).filter((t) => t.status === "open");
    store.post(
      this.key(ticket, "merge-card"),
      ticket.issue,
      clean(approvalCard(ticket, reasons, open, risk ?? "low"), this.c.secrets),
    );
    store.move(ticket, "merge_approval", {
      note: reasons.join("\n"),
      data: { reasons },
    });
    log.say(ticket.issue, `the PR waits for the project owner: ${reasons[0]}`);
  }
  /** The project owner's yes for one exact commit. Returns what to tell them. */
  approveMerge(ticket: Ticket, commit: string): string {
    const { store, log } = this.c;
    const { head = "", reasons = [], stage } = ticket.data;
    if (ticket.step !== "merge_approval")
      return `Ticket ${ticket.issue} isn't waiting for a merge approval`;
    if (commit.length < 7 || !head.startsWith(commit))
      return `Not approved: ${commit} isn't the commit that waits. Look at the PR again, then approve ${head}`;
    store.approveMerge(ticket.issue, head, reasons);
    const open = store.threads(ticket.issue).filter((t) => t.status === "open");
    for (const thread of open) {
      this.say(
        ticket,
        thread,
        "The project owner",
        "The project owner decided to merge without this.",
      );
      this.resolve(ticket, thread);
      store.saveThread(ticket.issue, thread);
    }
    store.post(
      this.key(ticket, "merge-approved"),
      ticket.issue,
      `The project owner approved merging commit ${head}. It doesn't count for any other commit.`,
    );
    // After open findings, the steps that hadn't run yet still have to.
    const next = !open.length
      ? "github_checks"
      : stage === "review"
        ? "qa"
        : "merge_check";
    store.move(ticket, next, { data: { ready: undefined } });
    log.say(ticket.issue, `merging ${short(head)} is approved`);
    return next === "github_checks"
      ? `Approved: ${short(head)} merges when the last checks pass`
      : `Approved: ${short(head)} goes on with the steps that are left`;
  }

  /** Someone else pushed to the PR. Nothing that passed or was approved counts for the new commit. */
  private async adopt(ticket: Ticket): Promise<void> {
    const { store, repo, log } = this.c;
    const { branch = "", head = "", round = 1, limit = round } = ticket.data;
    await repo.fetchMaster();
    const found = await repo.fetchBranch(branch);
    if (!found || !(await repo.isAncestor(head, found)))
      return this.askOwner(
        ticket,
        "The PR's branch was changed or deleted on GitHub in a way that drops tested commits. Put the branch back, then try again.",
      );
    // GitHub can be a moment behind its own branch. Look again soon.
    if (found === head) return this.wait("GitHub to show the newest commit");
    const base = await repo.forkPoint(found);
    store.transaction(() => {
      store.post(
        this.key(ticket, "new-commit"),
        ticket.issue,
        `The PR has a new commit, ${found}, that isn't from the runner. Everything is checked again from the start, and an approval of ${head} doesn't count for it.`,
      );
      store.move(ticket, "checks", {
        data: {
          // They may have added master, and that isn't the ticket's own work.
          base,
          adding: undefined,
          head: found,
          pushed: found,
          start: found,
          keep: true,
          limit: Math.max(limit, round + 1),
          card: undefined,
          ready: undefined,
          tested: undefined,
        },
      });
    });
    log.say(
      ticket.issue,
      "someone else added a commit to the PR, so everything is checked again",
    );
  }
  /** Looks again in a while. Nothing else runs meanwhile, because one ticket is worked on at a time. */
  private wait(what: string): void {
    this.c.store.setTimer("checks", this.c.store.now() + CHECKS_EVERY_MS, what);
    this.c.log.say(null, `Waiting for ${what}`);
  }

  private async githubChecks(ticket: Ticket): Promise<void> {
    const { store, github, log } = this.c;
    const { head = "", prNumber = 0, ready } = ticket.data;
    const pr = await github.pr(prNumber);
    // After a restart the merge may already have happened.
    if (pr.merged) return store.move(ticket, "merge");
    if (!pr.open)
      return this.askOwner(ticket, "The PR is closed. Open it again to go on.");
    if (pr.head !== head) return this.adopt(ticket);
    if (await this.behind(ticket)) return this.addMaster(ticket);
    if (pr.mergeable === false)
      return this.askOwner(
        ticket,
        "The PR has a conflict with master, and GitHub runs no checks then. Bring master into the branch, then try again.",
      );
    if (pr.draft) {
      await github.markReady(pr.id);
      this.c.at?.("marked ready");
    }
    if (!ready || ready.commit !== head)
      store.saveData(ticket, { ready: { commit: head, at: store.now() } });
    const runs = await github.checkRuns(head);
    const result = githubChecks(runs);
    if (result === "pending") {
      if (store.now() - (ticket.data.ready?.at ?? 0) < CHECKS_LIMIT_MS)
        return this.wait("GitHub's checks");
      return this.askOwner(
        ticket,
        "GitHub's checks didn't finish within an hour. Look at the PR's checks, then try again.",
        { ready: undefined },
      );
    }
    if (result === "failed") {
      const newest = newestRuns(runs);
      const failed = CHECK_NAMES.filter(
        (n) =>
          newest.get(n)?.conclusion !== "success" && !newest.get(n)?.refused,
      );
      return this.askOwner(
        ticket,
        `GitHub's checks ran and failed: ${failed.join(", ")}. This PR can't merge like this. Run them again on GitHub if it was bad luck, then try again. Or ask for a fix with \`luma changes\`.`,
        { ready: undefined },
      );
    }
    if (result === "refused" && (await github.masterRules()).checks)
      return this.askOwner(ticket, `${CHECKS_BLOCKED}.`, { ready: undefined });
    store.transaction(() => {
      if (result === "refused")
        store.post(
          `${ticket.issue}:refused:${head}`,
          prNumber,
          checkedComment(head),
        );
      store.move(ticket, result === "refused" ? "merged_result" : "merge", {
        data: { github: result },
      });
    });
    log.say(
      ticket.issue,
      result === "refused"
        ? "GitHub didn't start its checks, so the MacBook's checks decide"
        : "GitHub's five checks passed",
    );
  }

  /** Without GitHub's checks, runs the five checks on what master would be after the merge. */
  private async mergedResult(
    ticket: Ticket,
    signal: AbortSignal,
  ): Promise<void> {
    const { store, repo, log } = this.c;
    const { head = "", testing } = ticket.data;
    let now = testing?.head === head ? testing : undefined;
    if (!now) {
      const master = await repo.fetchMaster();
      if (await repo.isAncestor(master, head))
        return store.move(ticket, "merge", {
          data: { tested: { master, head } },
        });
      const commit = await repo.mergeResult(
        master,
        head,
        `${ticket.issue}-${ticket.seq}-merged`,
      );
      if (!commit)
        return this.askOwner(
          ticket,
          "The PR has a conflict with today's master. Bring master into the branch, then try again.",
        );
      now = { master, head, commit };
      store.saveData(ticket, { testing: now });
    }
    log.say(
      ticket.issue,
      "master has changed, so the five checks run on the result of the merge",
    );
    const results = await this.commands(
      ticket,
      now.commit,
      FIVE_CHECKS,
      signal,
    );
    const problems = [
      ...checkPassing(ticket.data.written ?? [], this.report(results)),
      ...results.filter((r) => !r.ok).map((r) => failedCheck(r)),
    ];
    if (problems.length)
      return this.askOwner(
        ticket,
        `The ticket works alone, but not together with today's master (${short(now.master)}):\n\n- ${problems.join("\n- ")}`,
        { testing: undefined },
      );
    store.move(ticket, "merge", {
      data: { testing: undefined, tested: { master: now.master, head } },
    });
    log.say(ticket.issue, "the result of the merge passes the five checks");
  }

  /** The last look and the merge. Everything is read again, because the wait can be long. */
  private async merge(ticket: Ticket): Promise<void> {
    const { store, github, repo, log } = this.c;
    const { head = "", prNumber = 0, prUrl = "", tested } = ticket.data;
    const pr = await github.pr(prNumber);
    if (!pr.merged) {
      if (pr.open && pr.head !== head) return this.adopt(ticket);
      if (pr.open && (await this.behind(ticket))) return this.addMaster(ticket);
      // Posts that wait for GitHub may still close a thread.
      if (store.unsent().length) return this.wait("comments to be posted");
      if (pr.open && pr.mergeable === null)
        return this.wait("GitHub to look for conflicts");
      const result = githubChecks(await github.checkRuns(head));
      if (result === "pending" || (pr.open && pr.draft))
        return store.move(ticket, "github_checks", {
          data: { ready: undefined },
        });
      const facts = await this.facts(ticket, pr, result);
      if (
        result === "refused" &&
        !facts.checksRequired &&
        !facts.mergedResultTested
      )
        return store.move(ticket, "merged_result", {
          data: { testing: undefined },
        });
      const { stop, ask } = mergeRules(facts);
      if (stop.length)
        return this.askOwner(
          ticket,
          `This PR can't merge:\n\n- ${stop.join("\n- ")}`,
          { retryStep: "github_checks" },
        );
      if (this.unapproved(ticket, ask).length)
        return store.move(ticket, "ask_merge", { data: { reasons: ask } });
      // Again right before the merge: reading the rest took a moment.
      if (result === "refused" && (await repo.fetchMaster()) !== tested?.master)
        return store.move(ticket, "merged_result", {
          data: { testing: undefined },
        });
      const refusal = await github.merge(prNumber, head);
      if (refusal !== null) return this.mergeRefused(ticket, refusal);
      this.c.at?.("merged");
    }
    store.transaction(() => {
      store.post(
        this.key(ticket, "merged"),
        ticket.issue,
        `Merged into master: ${prUrl} (commit ${head}). Nothing is deployed until the project owner starts the Deploy workflow.`,
      );
      store.move(ticket, "merged", { note: prUrl });
    });
    log.say(ticket.issue, `merged: ${prUrl}`);
  }
  /** GitHub said no. Something may have changed in that moment; otherwise a person has to look. */
  private async mergeRefused(ticket: Ticket, refusal: string): Promise<void> {
    const { head, prNumber = 0 } = ticket.data;
    const pr = await this.c.github.pr(prNumber);
    // Merged after all: the next look at this step finishes it.
    if (pr.merged) return;
    if (pr.open && pr.head !== head) return this.adopt(ticket);
    if (await this.behind(ticket)) return this.addMaster(ticket);
    this.askOwner(
      ticket,
      `GitHub refused to merge this PR, and trying again won't change that. Its reason:\n\n${tail(refusal, 800)}`,
      { retryStep: "github_checks" },
    );
  }
}
