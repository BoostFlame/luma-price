import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { ToolError } from "./exec.ts";
import type { Step, Store, Ticket } from "./store.ts";

export const HELP = `How to use it:
  luma start                         work on ready tickets until you press Ctrl+C
  luma dashboard                     keep the dashboard on until you press Ctrl+C
  luma open                          open the dashboard in the browser, signed in
  luma phone on                      open the dashboard to your phone, through Tailscale ("off" undoes it)
  luma login on                      start the runner and the dashboard with the Mac ("off" undoes it)
  luma queue 17 18                   mark tickets 17 and 18 ready, so the runner takes them in turn
  luma status                        what is running, and what waits for you
  luma answer 17 "1: only Admins"    answer the architect's questions ("OK to all" also works)
  luma approve-design 17 1           approve Design v1 of ticket 17
  luma approve 17 2                  approve Plan v2 of ticket 17
  luma changes 17 "what to change"   ask for a change to the design or plan that waits, or to the PR
  luma merge 17 <commit>             approve merging exactly this commit of ticket 17
  luma accept 17 <code>              let agents work from the ticket text you just read
  luma seen 17                       take ticket 17's urgent findings off the top of the status
  luma retry 17                      try again after a problem
  luma stop 17                       stop ticket 17
  luma pause                         stop working after the current step
  luma resume                        work again`;

export type Command = {
  type: string;
  issue: number | null;
  payload: Record<string, unknown>;
};

/** Reads what was typed. Throws a readable message when it isn't complete. */
export function readCommand(args: string[]): Command {
  const [type = "", ticket, ...rest] = args;
  if (type === "pause" || type === "resume")
    return { type, issue: null, payload: {} };
  if (type === "queue") {
    const issues = args.slice(1);
    if (!issues.length || !issues.every((n) => /^\d{1,9}$/.test(n)))
      throw new ToolError("Which tickets? For example: luma queue 17 18");
    return { type, issue: null, payload: { issues: issues.map(Number) } };
  }
  if (
    ![
      "answer",
      "approve",
      "approve-design",
      "changes",
      "merge",
      "accept",
      "seen",
      "retry",
      "stop",
    ].includes(type)
  )
    throw new ToolError(HELP);
  if (!/^\d+$/.test(ticket ?? ""))
    throw new ToolError(
      `Which ticket? For example: luma ${type} 17\n\n${HELP}`,
    );
  const text = rest.join(" ").trim();
  if (type === "approve" || type === "approve-design") {
    const version = /^v?(\d+)$/i.exec(text)?.[1];
    if (!version)
      throw new ToolError(
        `Which version did you look at? For example: luma ${type} 17 2`,
      );
    return {
      type,
      issue: Number(ticket),
      payload: { version: Number(version) },
    };
  }
  if (type === "accept" && !/^[0-9a-f]{12}$/.test(text))
    throw new ToolError(
      "Which text? The ticket has the full command, for example: luma accept 17 0a1b2c3d4e5f",
    );
  if (type === "merge") {
    if (!/^[0-9a-f]{7,40}$/i.test(text))
      throw new ToolError(
        "Which commit did you look at? The ticket has the full command, for example: luma merge 17 1a2b3c4",
      );
    return {
      type,
      issue: Number(ticket),
      payload: { commit: text.toLowerCase() },
    };
  }
  if ((type === "answer" || type === "changes") && !text)
    throw new ToolError(`What is the text? For example: luma ${type} 17 "..."`);
  return { type, issue: Number(ticket), payload: text ? { text } : {} };
}

export function sendCommand(store: Store, command: Command): string {
  const key = `command:${randomUUID()}`;
  store.addEvent(key, command.type, command.issue, command.payload);
  return key;
}

/** Names one running program. The start time tells it apart from a later one with the same number. */
export function identity(pid: number): string {
  try {
    const started = execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], {
      env: { ...process.env, LC_ALL: "C", TZ: "UTC" },
      stdio: ["ignore", "pipe", "ignore"],
    });
    return `${pid} ${started.toString().trim().replace(/\s+/g, " ")}`;
  } catch {
    return "";
  }
}
/** Whether the runner is on. After a crash or a restart of the Mac its name is still saved. */
export function isOn(store: Store): boolean {
  const saved = store.meta("worker");
  return !!saved && saved === identity(Number(saved.split(" ")[0]));
}

/** Waits and problems, for the status and the dashboard. */
export function notices(store: Store): string[] {
  const lines: string[] = [];
  const start = store.meta("start_problem");
  if (start)
    lines.push(
      `The runner couldn't start, or stopped on a problem: ${(JSON.parse(start) as { text: string }).text}`,
    );
  const paused = store.meta("paused");
  if (paused) lines.push(`Paused: ${paused}`);
  const limit = store.timer("limit");
  if (limit)
    lines.push(
      `The Claude plan limit is reached. Work goes on by itself at ${when(limit.due)}.`,
    );
  const trouble = store.timer("trouble");
  if (trouble)
    lines.push(
      `A tool failed. Next try at ${when(trouble.due)}: ${trouble.reason.split("\n")[0]}`,
    );
  const github = store.meta("github_problem");
  if (github) lines.push(github);
  const checks = store.timer("checks");
  if (checks)
    lines.push(
      `Waiting for ${checks.reason}. Next look at ${when(checks.due)}.`,
    );
  for (const ticket of store.tickets()) {
    const others = Number(store.meta(`others:${ticket.issue}`) ?? 0);
    if (others && ticket.step !== "merged" && ticket.step !== "stopped")
      lines.push(
        `Ticket ${ticket.issue}: ${others} comment(s) by other people were left out. Agents never see them.`,
      );
  }
  const unsent = store.unsent().length;
  if (unsent) lines.push(`${unsent} comment(s) still to post on GitHub.`);
  return lines;
}

/** Steps where nothing happens until the project owner does something. */
export const NEEDS_OWNER: readonly Step[] = [
  "design_approval",
  "answers",
  "approval",
  "merge_approval",
  "needs_owner",
];
export const when = (time: number) =>
  new Date(time).toLocaleString("sv-SE").slice(0, 16);
export const DOING: Record<string, string> = {
  design: "the designer agent makes the design",
  design_publish: "the runner puts the design on GitHub",
  architect: "the architect is planning",
  tests: "the developer agent writes the tests",
  verify_tests: "the runner checks the new tests",
  build: "the developer agent writes the code",
  checks: "the runner runs the five checks",
  publish: "the runner puts the code on GitHub",
  review: "Code review and Security look at the PR",
  qa: "QA tests the app",
  triage: "the product owner agent sorts findings for other tickets",
  fix: "the developer agent answers the findings",
  merge_check: "the merge agent looks for a reason to ask you",
  ask_merge: "getting ready to ask you about the merge",
  github_checks: "GitHub's own checks",
  merged_result: "the runner tests the result of the merge",
  merge: "the runner does the last checks and merges",
};

export function status(store: Store, running: boolean): string {
  const tickets = store.tickets();
  const lines = [
    running
      ? "The runner is on."
      : "The runner is off. Start it with: luma start",
  ];
  const urgent = store.urgent();
  if (urgent.length)
    lines.push(
      "",
      "URGENT (after reading one: luma seen <ticket>)",
      ...urgent.map(({ issue, thread }) =>
        [
          `  Found in ticket ${issue}: ${thread.title}. ${thread.urgent ?? "It is about security, in code that may already be in use"}`,
          ...(thread.private
            ? [
                `    Kept on this Mac, not on GitHub. ${thread.body.replace(/\s*\n\s*/g, " ")}`,
                `    Place: ${thread.path ?? "no single place"}${thread.line ? `:${thread.line}` : ""}`,
              ]
            : []),
        ].join("\n"),
      ),
      "",
    );
  lines.push(...notices(store));

  const section = (
    title: string,
    list: Ticket[],
    text: (t: Ticket) => string,
  ) => {
    lines.push(
      "",
      title,
      ...(list.length
        ? list.map((t) => `  Ticket ${t.issue}, ${t.title}: ${text(t)}`)
        : ["  Nothing"]),
    );
  };
  const current = store.meta("current");
  section(
    "Needs you",
    tickets.filter((t) => NEEDS_OWNER.includes(t.step)),
    (t) => {
      if (t.step === "answers")
        return `${store.openQuestions(t.issue).length} question(s) to answer\n${store
          .openQuestions(t.issue)
          .map(
            (q) =>
              `    ${q.number}. ${q.question} (recommended: ${q.recommendation})`,
          )
          .join("\n")}`;
      if (t.step === "design_approval") {
        const version = store.latestDesign(t.issue)?.version;
        return `Design v${version} to look at: ${t.data.prUrl}\n    luma approve-design ${t.issue} ${version}`;
      }
      if (t.step === "approval")
        return `Plan v${store.latestPlan(t.issue)?.version} to approve`;
      if (t.step === "merge_approval")
        return `PR to approve: ${t.data.prUrl}\n    ${t.note.replaceAll("\n", "\n    ")}\n    luma merge ${t.issue} ${t.data.head}`;
      return t.note.split("\n").slice(0, 3).join("\n    ");
    },
  );
  section(
    "Working on",
    tickets.filter((t) => t.step in DOING && String(t.issue) === current),
    (t) => DOING[t.step] ?? "",
  );
  section(
    "In the queue",
    tickets.filter((t) => t.step in DOING && String(t.issue) !== current),
    (t) => `next: ${DOING[t.step]}`,
  );
  section(
    "Merged",
    tickets.filter((t) => t.step === "merged").slice(-5),
    (t) => t.note,
  );
  return lines.join("\n");
}
