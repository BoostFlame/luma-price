import { homedir, hostname, userInfo } from "node:os";
import path from "node:path";

import { REPO, stateDir } from "./config.ts";
import type { ReviewAnswer, TriageAnswer } from "./review.ts";
import type { Risk } from "./rules.ts";
import type { Design, Question, Thread, Ticket } from "./store.ts";

export type Plan = {
  in_short: string;
  risk: { level: "low" | "medium" | "high"; reason: string };
  decisions: { question: string; answer: string; recommendation: string }[];
  what_could_go_wrong: { risk: string; avoided_by: string; undo: string }[];
  tests: PlannedTest[];
  files: {
    path: string;
    action: "add" | "change" | "delete";
    change: string;
  }[];
  steps: { do: string; true_after: string }[];
  technical_choices: { choice: string; why: string }[];
  not_included: string[];
};
export type PlannedTest = {
  criterion: string;
  file: string | null;
  test: string;
  type: "unit" | "database" | "e2e" | "role" | "screenshot";
  expected_today: "fail" | "pass";
  why_today: string;
};
export type VersionNote = {
  what_changed: string;
  why: string;
  asked_by: string;
};

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Names of this Mac and its user. Short or everyday ones are left out: they'd match normal text. */
export function localNames(host: string, user: string): RegExp | null {
  const everyday = ["root", "runner", "admin", "user", "node", "localhost"];
  const names = [host.replace(/\.(local|lan|home)$/, ""), user].filter(
    (n) => n.length > 5 && !everyday.includes(n.toLowerCase()),
  );
  return names.length
    ? new RegExp(
        `(?<!\\w)(${names.map(escaped).join("|")})(\\.local)?(?!\\w)`,
        "gi",
      )
    : null;
}
const LOCAL_NAMES = localNames(hostname(), userInfo().username);

/** The home folder and the runner's own, which can be anywhere. Read each time: they are settings. */
function localFolders(): RegExp | null {
  const folders = [homedir(), userInfo().homedir, stateDir()]
    .map((f) => path.resolve(f))
    .filter((f) => f !== "/")
    .sort((a, b) => b.length - a.length);
  return folders.length
    ? new RegExp(
        `(?<![\\w./-])(/private)?(${folders.map(escaped).join("|")})(?![\\w-])(/[^\\s"'\`)\\]:,;]*)?`,
        "g",
      )
    : null;
}

/** Takes out addresses inside a Tailscale network, and its logins that aren't email addresses. */
export const hideNetwork = (text: string): string =>
  text
    .replace(/(?<![\w-])([\w-]+\.)+ts\.net(?![\w-])/gi, "[private address]")
    .replace(/[\w.+-]+@(github|passkey)\b(?!\.?[\w-])/gi, "[login]");

/** Takes out email addresses. Made-up test ones may stay. */
export const hideEmails = (text: string): string =>
  text.replace(
    /[\w.+-]+@(?!(?:[\w-]+\.)*(?:example\.(?:com|org|net)|invalid|test|localhost)\b)[\w-]+(\.[\w-]+)*\.[a-z]{2,}/gi,
    "[email address]",
  );

/** Takes out everything that looks like a key, a token or a password in an address. */
export const hideKeys = (text: string): string =>
  text
    .replace(
      /sk-ant-[\w-]+|gh[opsur]_\w{20,}|github_pat_\w{20,}|sb_(secret|publishable)_[\w-]+|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]+/g,
      "[hidden]",
    )
    .replace(/(\w+:\/\/[^\s:/@]+):[^\s@/]+@/g, "$1:[hidden]@");

/**
 * Makes text safe to post on a public repository: no keys, no folders, names or email addresses
 * of this Mac, no hidden markers and no accidental mentions.
 */
export function clean(
  text: string,
  secrets: string[] = [],
  names = LOCAL_NAMES,
): string {
  let safe = text;
  for (const secret of secrets)
    if (secret) safe = safe.replaceAll(secret, "[hidden]");
  safe = hideKeys(safe);
  const folders = localFolders();
  if (folders) safe = safe.replace(folders, "[a folder on the MacBook]");
  safe = hideEmails(
    hideNetwork(safe).replace(
      /(?<![\w.])(\/private)?\/(Users|home|tmp|var\/folders)\/[^\s"'`)\]:,;]+/g,
      "[a folder on the MacBook]",
    ),
  );
  if (names) safe = safe.replace(names, "[hidden]");
  // Repeats, because removing one marker can join two halves into a new one.
  while (/<!--|-->/.test(safe)) safe = safe.replace(/<!--|-->/g, "");
  return safe.replace(/(^|[^\w`/.])@(?=[a-z\d])/gi, "$1@\u200b");
}

const cell = (text: string) =>
  text.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
function table(head: string[], rows: string[][]): string {
  if (!rows.length) return "None";
  return [head, head.map(() => "---"), ...rows.map((row) => row.map(cell))]
    .map((row) => `| ${row.join(" | ")} |`)
    .join("\n");
}
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The comment for one plan version, in the layout of plan-template.md. */
export function planComment(
  plan: Plan,
  note: VersionNote,
  version: number,
): string {
  const high = plan.risk.level === "high";
  return [
    `# Plan v${version}`,
    `**What changed${version > 1 ? ` since v${version - 1}` : ""}**: ${note.what_changed}\n**Why**: ${note.why}\n**Asked by**: ${note.asked_by}`,
    `## 1. In short\n${plan.in_short}`,
    `## 2. Risk\n${capital(plan.risk.level)}: ${plan.risk.reason} Approval needed: ${high ? "yes" : "no"}.`,
    `## 3. Decisions\n${table(
      ["Question", "Answer", "What the architect recommended"],
      plan.decisions.map((d) => [d.question, d.answer, d.recommendation]),
    )}`,
    `## 4. What could go wrong\n${table(
      ["Risk", "How the plan avoids it", "How to undo it"],
      plan.what_could_go_wrong.map((r) => [r.risk, r.avoided_by, r.undo]),
    )}`,
    `## 5. Tests\n${table(
      ["Criterion", "Test", "Type", "Why it fails today"],
      plan.tests.map((t) => [
        t.criterion,
        t.file ? `${t.test} (\`${t.file}\`)` : t.test,
        t.type,
        t.expected_today === "pass"
          ? `Already passes and must keep passing: ${t.why_today}`
          : t.why_today,
      ]),
    )}`,
    `## 6. Files\n${table(
      ["File", "Add, change or delete", "Exact change"],
      plan.files.map((f) => [`\`${f.path}\``, f.action, f.change]),
    )}`,
    `## 7. Steps\n${plan.steps.map((s, i) => `${i + 1}. ${s.do} After this: ${s.true_after}`).join("\n")}`,
    `## 8. Technical choices\n${plan.technical_choices.map((c) => `- ${c.choice}: ${c.why}`).join("\n") || "None"}`,
    `## 9. Not included\n${plan.not_included.map((n) => `- ${n}`).join("\n") || "None"}`,
  ].join("\n\n");
}

/** The comment for one design version. */
export function designComment(
  issue: number,
  design: Design,
  prUrl: string,
): string {
  const { version, commit, summary, screens, lowestContrast } = design;
  const code = `https://github.com/${REPO}`;
  return [
    `# Design v${version}`,
    summary,
    `**Screens** ([see them all](${code}/tree/${commit}/docs/designs/${issue}/screens))\n\n${screens.map((s) => `- [${s.name.replace(/[[\]\n]/g, " ")}](${code}/blob/${commit}/${s.file})`).join("\n")}`,
    `Lowest text contrast the designer measured: ${lowestContrast === null ? "not measured" : `${lowestContrast}:1`}.`,
    `**To try it**, open the preview of the draft PR (${prUrl}) and add \`/designs/${issue}/index.html\` to its address.`,
    `**To approve this version**, use the dashboard or run \`luma approve-design ${issue} ${version}\` on the MacBook. To change it, run \`luma changes ${issue} "what to change"\`. Nothing is planned or built until a version is approved.`,
  ].join("\n\n");
}

export function questionsComment(questions: Question[]): string {
  const list = questions.map((q) =>
    [
      `**${q.number}. ${q.question}**`,
      ...q.options.map((o) => `- ${o}`),
      `Recommended: ${q.recommendation}. ${q.why}`,
    ].join("\n"),
  );
  return [
    "## Questions before the plan",
    ...list,
    "**To answer**, reply here with one line per question, such as `1: only Admins`. Reply `OK to all` to accept every recommendation. There is no plan until every question has an answer.",
  ].join("\n\n");
}

/**
 * Reads answers from a comment. "OK to all" accepts the recommendations; "2: text" answers one
 * question, and wins over "OK to all". Text that fits neither answers nothing.
 */
export function readAnswers(
  text: string,
  open: Question[],
): Map<number, string> {
  const answers = new Map<number, string>();
  if (/^\s*(ok(ay)?( to|,)? all|ok a todo)\b/im.test(text))
    for (const q of open) answers.set(q.number, q.recommendation);
  let current: number | null = null;
  for (const line of text.split("\n")) {
    const start = /^\s*(?:\*\*)?(\d{1,2})\s*[:.)]\s*(?:\*\*)?\s*(.*)$/.exec(
      line,
    );
    if (start) {
      const number = Number(start[1]);
      current =
        open.some((q) => q.number === number) && start[2]?.trim()
          ? number
          : null;
      if (current) answers.set(current, (start[2] ?? "").trim());
    } else if (!line.trim()) current = null;
    else if (current)
      answers.set(current, `${answers.get(current)} ${line.trim()}`);
  }
  return answers;
}

const SEVERITIES: Record<Thread["severity"], string> = {
  bug: "Bug",
  rule: "Broken rule",
  vuln: "Security problem",
  suggestion: "Suggestion",
};
const where = (t: { path: string | null; line: number | null }) =>
  t.path ? `\`${t.path}${t.line ? `:${t.line}` : ""}\`` : "";

/** The first comment of a thread. */
export function threadBody(
  thread: Thread,
  by: string,
  at: { path: string; line: number | null },
  elsewhere: boolean,
): string {
  const moved =
    thread.path !== null &&
    (at.path !== thread.path || at.line !== thread.line);
  return [
    `**${elsewhere ? "Maybe for another ticket" : SEVERITIES[thread.severity]}: ${thread.title}** (${by}, round ${thread.round}, ${thread.id})`,
    thread.urgent ? `**Urgent**: ${thread.urgent}` : "",
    thread.body,
    moved ? `Place: ${where(thread)}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** What one reviewer says in one round. Posted every time, even with no findings. */
export function reviewComment(
  by: string,
  round: number,
  commit: string,
  answer: ReviewAnswer,
  found: {
    started: Thread[];
    elsewhere: Thread[];
    hidden: number;
    late: {
      title: string;
      body: string;
      path: string | null;
      line: number | null;
    }[];
  },
): string {
  const list = (title: string, rows: string[]) =>
    rows.length ? `**${title}**\n${rows.map((r) => `- ${r}`).join("\n")}` : "";
  const refused = answer.reply_checks.filter(
    (c) => c.result === "does_not_hold",
  );
  const held = answer.reply_checks.length - refused.length;
  const clear = !found.started.length && !refused.length;
  return [
    `## ${by}, round ${round}: ${clear ? "nothing to fix" : "changes needed"}`,
    `Commit ${commit}`,
    // The summary may repeat the details.
    found.hidden
      ? `${found.hidden} finding(s) about code outside this PR are kept private. The project owner sees them first.`
      : answer.summary,
    list(
      "Findings, each in its own thread",
      found.started.map(
        (t) => `${t.id}, ${SEVERITIES[t.severity].toLowerCase()}: ${t.title}`,
      ),
    ),
    list(
      "Answers that don't hold",
      refused.map((c) => `${c.thread_id}: ${c.reason}`),
    ),
    held ? `Answers checked and accepted: ${held}` : "",
    list(
      "Maybe for another ticket, the product owner agent decides",
      found.elsewhere.map((t) => `${t.id}: ${t.title}`),
    ),
    list(
      "Ideas that don't hold up the merge",
      found.late.map((f) =>
        [f.title, where(f), f.body].filter(Boolean).join(". "),
      ),
    ),
    list(
      "Test changes",
      (answer.test_change_checks ?? []).map(
        (c) => `\`${c.file}\`: ${c.result}. ${c.reason}`,
      ),
    ),
    answer.results
      ? table(
          ["Criterion", "Result", "Note"],
          answer.results.map((r) => [
            r.criterion,
            r.status.replace("_", " "),
            r.note,
          ]),
        )
      : "",
    list(
      "Scanners",
      (answer.scanners ?? []).map(
        (s) => `${s.name}: ${s.ran ? "ran" : "did NOT run"}`,
      ),
    ),
    list(
      "Scanner results that aren't real problems",
      (answer.dismissed ?? []).map((d) => `${d.result}: ${d.reason}`),
    ),
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function triageComment(
  decisions: TriageAnswer["decisions"],
  tracked: Map<number, number>,
  titles: Map<string, string>,
  summary: string,
  pr: number,
): string {
  const names = {
    belongs_here: "Fixed in this ticket",
    duplicate: "Already tracked in",
    new_ticket: "New ticket in Backlog:",
    not_a_problem: "Not a problem",
  };
  const rows = decisions.map((d, i) => [
    d.finding_ids.map((id) => titles.get(id) ?? id).join("; "),
    `${names[d.answer]}${tracked.has(i) ? ` #${tracked.get(i)}` : ""}`,
    d.reason,
  ]);
  return `## Findings that may belong elsewhere (PR #${pr})\n\n${summary}\n\n${table(["Finding", "Decision", "Why"], rows)}`;
}

export const checkedComment = (commit: string) =>
  `## GitHub didn't start its checks\n\nThis is about the GitHub account (billing or free minutes), not about the code. The MacBook ran the same five checks (lint, typecheck, unit, e2e, build) on commit ${commit} and they passed. If master has changed since, the runner also tests the result of the merge before it merges.`;

/** What the project owner reads before deciding about one commit. */
export function approvalCard(
  ticket: Ticket,
  reasons: string[],
  open: Thread[],
  risk: Risk,
): string {
  const {
    head = "",
    prUrl,
    card,
    said = {},
    riskReasons = [],
    untested = [],
    round,
  } = ticket.data;
  const last = (thread: Thread, developer: boolean) =>
    thread.replies.findLast(
      (r) => (r.by === "The developer agent") === developer,
    )?.text;
  const names =
    card?.commit === head
      ? card.conclusions
      : {
          code_review: said["code-review"],
          security: said.security,
          qa: said.qa,
        };
  return [
    `## Waiting for your approval to merge`,
    `PR: ${prUrl}\nCommit: ${head}\nRisk: ${risk}${riskReasons.length ? `. ${riskReasons.join(" ")}` : ""}\nRounds of review: ${round}`,
    `**Why you are asked**\n${reasons.map((r) => `- ${r}`).join("\n")}`,
    card?.commit === head
      ? `**What changes in the app**\n${card.what_changed}`
      : "",
    `**What the reviewers say**\n- Code review: ${names.code_review ?? "hasn't looked"}\n- Security: ${names.security ?? "hasn't looked"}\n- QA: ${names.qa ?? "hasn't looked yet, and will before the merge"}`,
    untested.length
      ? `**Not tested**\n${untested.map((u) => `- ${u}`).join("\n")}`
      : "",
    ...open.map(
      (t) =>
        `**${t.id}, still open: ${t.title}** ${where(t)}\n- The finding: ${t.body}\n- The developer agent says: ${last(t, true) ?? "nothing yet"}\n- The reviewer says: ${last(t, false) ?? "the finding above"}`,
    ),
    `**To merge exactly this commit**: \`luma merge ${ticket.issue} ${head}\`\n**To ask for a change**: \`luma changes ${ticket.issue} "what to change"\``,
  ]
    .filter(Boolean)
    .join("\n\n");
}
