import path from "node:path";

import { FIVE_CHECKS, newTests } from "./checks.ts";
import { type DeveloperAnswer as BuildAnswer, tail } from "./agents.ts";
import { MAX_ROUNDS } from "./config.ts";
import { ReviewSteps } from "./review.ts";
import { promptFor, writeInput } from "./context.ts";
import { must } from "./exec.ts";
import {
  checkFailing,
  checkPassing,
  isTestFile,
  type WrittenTest,
} from "./planned-tests.ts";
import {
  clean,
  type Plan,
  planComment,
  questionsComment,
  type VersionNote,
} from "./render.ts";
import type { Ticket } from "./store.ts";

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
const LEVELS = ["low", "medium", "high"] as const;

/** Does the next step of one ticket. Each step can be repeated safely after a crash. */
export class Steps extends ReviewSteps {
  async advance(ticket: Ticket, signal: AbortSignal): Promise<void> {
    if (ticket.step === "architect") return this.architect(ticket, signal);
    if (ticket.step === "tests") return this.tests(ticket, signal);
    if (ticket.step === "verify_tests") return this.verifyTests(ticket, signal);
    if (ticket.step === "build") return this.build(ticket, signal);
    if (ticket.step === "checks") return this.checks(ticket, signal);
    if (ticket.step === "publish") return this.publish(ticket, signal);
    return this.review(ticket, signal);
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
      store.addPlan(
        ticket.issue,
        plan.risk.level,
        JSON.stringify({ ...plan, note }),
      );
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
        data: {
          ...kept,
          head: run.head ?? undefined,
          pr,
          departures: answer.departures,
          testChanges: answer.test_changes,
          handoff: answer.handoff,
        },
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
      return this.again(ticket, ticket.data.pushed ? "fix" : "build", problem, {
        sameRound: undefined,
      });
    }
    store.move(ticket, "publish", { data: { checked: ticket.data.head } });
    log.say(ticket.issue, "all five checks passed");
  }

  /** Puts the finished commit on GitHub, with the answers to the threads, and starts the next round. */
  private async publish(ticket: Ticket, signal: AbortSignal): Promise<void> {
    const { store, github, repo, log } = this.c;
    const { branch = "", head = "", pr, pushed, replies = [] } = ticket.data;
    const { version } = this.plan(ticket);
    if (pushed !== head) {
      // Everything pushed is public at once and forever, so secrets are looked for before.
      const scan = await this.scan(ticket, signal);
      if (!scan["status.txt"]?.includes("gitleaks: ran"))
        return this.askOwner(
          ticket,
          "The search for secrets didn't run, so nothing was pushed.",
        );
      const leaks = JSON.parse(scan["gitleaks.json"] ?? "[]") as {
        File: string;
        StartLine: number;
        RuleID: string;
      }[];
      if (leaks.length)
        return this.again(
          ticket,
          pushed ? "fix" : "build",
          `Nothing was pushed, because these look like secrets:\n${leaks.map((l) => `- ${l.File}:${l.StartLine} (${l.RuleID})`).join("\n")}\nTake them out of every new commit, not only the last one. If one isn't a real secret, say so with status \`blocked\`.`,
        );
    }
    const issue = await github.issue(ticket.issue);
    const label = issue.labels.includes("allow:pipeline")
      ? await github.labelAdded(ticket.issue, "allow:pipeline")
      : null;
    let open = await github.openPr(branch);
    // GitHub's own checks run only at the end, so a PR that gets another commit is a draft again.
    if (open && pushed !== head) {
      const now = await github.pr(open.number);
      if (!now.draft) await github.toDraft(now.id);
    }
    await repo.push(ticket.issue, branch, head, label?.byOwner ?? false);
    this.c.at?.("pushed");

    const written = clean(pr?.body ?? "", this.c.secrets).slice(0, 50_000);
    const closes = `Closes #${ticket.issue}`;
    const body = [
      written.includes(closes) ? "" : closes,
      written,
      `## Checked on the MacBook\n\nLint, typecheck, build, unit tests (with the database) and browser tests passed on commit ${head}, run by the runner and not by an agent. Built from Plan v${version} on the ticket. Code review, Security and QA write their results below.`,
    ]
      .filter(Boolean)
      .join("\n\n");
    const title = clean(pr?.title ?? `feat: ${ticket.title}`, this.c.secrets)
      .replace(/\s+/g, " ")
      .slice(0, 70);
    if (open) await github.editPr(open.number, { title, body });
    else {
      open = await github.createDraftPr(branch, title, body);
      this.c.at?.("pr created");
    }
    const { number, url } = open;
    const round = (ticket.data.round ?? 0) + (ticket.data.sameRound ? 0 : 1);
    store.transaction(() => {
      if (!ticket.data.prNumber)
        store.post(
          this.key(ticket, "pr"),
          ticket.issue,
          `The build is finished and the five checks passed on the MacBook. Draft PR: ${url}`,
        );
      this.postReplies(ticket, number, replies, round);
      const sorting = store
        .threads(ticket.issue)
        .some((t) => t.status === "sorting");
      store.move(ticket, sorting ? "triage" : "review", {
        data: {
          prNumber: number,
          prUrl: url,
          pushed: head,
          round,
          limit: Math.max(ticket.data.limit ?? MAX_ROUNDS, round),
          stage: "publish",
          replies: [],
          request: undefined,
          sameRound: undefined,
        },
      });
    });
    log.say(ticket.issue, `round ${round} of reviews starts: ${url}`);
  }
}
