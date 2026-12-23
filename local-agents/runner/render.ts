import type { Question } from "./store.ts";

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

/** Makes agent text safe to post: no keys, no hidden markers, no accidental mentions. */
export function clean(text: string, secrets: string[] = []): string {
  let safe = text;
  for (const secret of secrets)
    if (secret) safe = safe.replaceAll(secret, "[hidden]");
  safe = safe.replace(
    /sk-ant-[\w-]+|gh[opsu]_\w{20,}|github_pat_\w{20,}/g,
    "[hidden]",
  );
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
