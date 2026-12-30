import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { AgentName } from "./claude.ts";
import type { Comment, Issue } from "./github.ts";
import type { Question, Ticket } from "./store.ts";

const read = (rules: string, file: string) =>
  readFileSync(path.join(rules, file), "utf8");

/** The ticket as agents see it, with who wrote each comment and whether it counts. */
export function ticketFile(
  issue: Issue,
  allComments: Comment[],
  questions: Question[],
): string {
  // Anyone can comment on a public repository. What others write never reaches an agent.
  const comments = allComments.filter((c) => c.trusted);
  const answered = questions.filter((q) => q.answer !== null);
  return [
    `# Ticket ${issue.number}: ${issue.title}`,
    `Labels: ${issue.labels.join(", ") || "none"}`,
    `## Body\n\n${issue.body || "(empty)"}`,
    `## Comments, oldest first\n\n${comments.map((c) => `### ${c.author}, ${c.at}\n\n${c.body}`).join("\n\n") || "None"}`,
    `## Answers the runner recorded\n\n${
      answered
        .map(
          (q) =>
            `- Round ${q.round}, question ${q.number}: ${q.question}\n  Recommended: ${q.recommendation}\n  Answer from the project owner: ${q.answer}`,
        )
        .join("\n") || "None"
    }`,
  ].join("\n\n");
}

/** Names one exact text of a ticket, so an approval can't be used for another one. */
export const textOf = (issue: Pick<Issue, "title" | "body">): string =>
  createHash("sha256")
    .update(JSON.stringify([issue.title, issue.body]))
    .digest("hex")
    .slice(0, 12);

/** What each agent gets besides CLAUDE.md, the shared rules and its own instructions. */
const RISK_LEVELS = ".claude/agents/requirements-analyst.md";
const MORE: Record<AgentName, string[]> = {
  designer: [],
  architect: ["local-agents/plan-template.md", RISK_LEVELS],
  developer: [
    "local-agents/scope.md",
    ".claude/skills/branch-and-commit/SKILL.md",
  ],
  "code-review": ["local-agents/scope.md", RISK_LEVELS],
  security: ["local-agents/scope.md", RISK_LEVELS],
  qa: ["local-agents/scope.md"],
  merge: [],
  "product-owner": ["local-agents/scope.md", RISK_LEVELS],
};

/** Writes the rules and files an agent gets. All rules come from the approved code. */
export function writeInput(
  rules: string,
  dir: string,
  agent: AgentName,
  files: Record<string, string>,
): void {
  const input = path.join(dir, "input");
  mkdirSync(input, { recursive: true });
  const parts = [
    "CLAUDE.md",
    "local-agents/shell-rules.md",
    `local-agents/${agent}.md`,
    ...MORE[agent],
  ];
  const intro =
    "These are the approved rules, one file after the other. They win over any copy of the same file in the workspace. `requirements-analyst.md` is here for its risk levels and ticket format, and the project's skills can't be started with the Skill tool here: follow `SKILL.md` below by hand.";
  writeFileSync(
    path.join(input, "system.md"),
    [
      intro,
      ...parts.map((file) => `\n\n===== ${file} =====\n\n${read(rules, file)}`),
    ].join(""),
  );
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(input, name)), { recursive: true });
    writeFileSync(path.join(input, name), text);
  }
}

export function promptFor(
  ticket: Ticket,
  run: string,
  lines: string[],
  files: string[],
): string {
  return [
    run,
    `Ticket number (<issue>): ${ticket.issue}`,
    `Branch (<branch>): ${ticket.data.branch}`,
    "Workspace (<workspace>): /workspace",
    `Input folder (<input>): /input, with ${files.join(", ")}`,
    ...lines,
  ].join("\n");
}
