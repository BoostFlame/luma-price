import { randomUUID } from "node:crypto";

import { ToolError } from "./exec.ts";
import type { Store, Ticket } from "./store.ts";

export const HELP = `How to use it:
  luma start                         work on ready tickets until you press Ctrl+C
  luma status                        what is running, and what waits for you
  luma answer 17 "1: only Admins"    answer the architect's questions ("OK to all" also works)
  luma approve 17 2                  approve Plan v2 of ticket 17
  luma changes 17 "what to change"   ask for a new version of the plan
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
  if (!["answer", "approve", "changes", "retry", "stop"].includes(type))
    throw new ToolError(HELP);
  if (!/^\d+$/.test(ticket ?? ""))
    throw new ToolError(
      `Which ticket? For example: luma ${type} 17\n\n${HELP}`,
    );
  const text = rest.join(" ").trim();
  if (type === "approve") {
    const version = /^v?(\d+)$/i.exec(text)?.[1];
    if (!version)
      throw new ToolError(
        "Which version did you read? For example: luma approve 17 2",
      );
    return {
      type,
      issue: Number(ticket),
      payload: { version: Number(version) },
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

const when = (time: number) =>
  new Date(time).toLocaleString("sv-SE").slice(0, 16);
const DOING: Record<string, string> = {
  architect: "the architect is planning",
  tests: "the developer agent writes the tests",
  verify_tests: "the runner checks the new tests",
  build: "the developer agent writes the code",
  checks: "the runner runs the five checks",
  publish: "the runner opens the draft PR",
};

export function status(store: Store, running: boolean): string {
  const tickets = store.tickets();
  const lines = [
    running
      ? "The runner is on."
      : "The runner is off. Start it with: luma start",
  ];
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
  const unsent = store.unsent().length;
  if (unsent) lines.push(`${unsent} comment(s) still to post on GitHub.`);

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
    tickets.filter((t) =>
      ["answers", "approval", "needs_owner"].includes(t.step),
    ),
    (t) => {
      if (t.step === "answers")
        return `${store.openQuestions(t.issue).length} question(s) to answer\n${store
          .openQuestions(t.issue)
          .map(
            (q) =>
              `    ${q.number}. ${q.question} (recommended: ${q.recommendation})`,
          )
          .join("\n")}`;
      if (t.step === "approval")
        return `Plan v${store.latestPlan(t.issue)?.version} to approve`;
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
    "Draft PR open",
    tickets.filter((t) => t.step === "pr_open"),
    (t) => t.note,
  );
  return lines.join("\n");
}
