// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  type CheckRun,
  githubChecks,
  type MergeFacts,
  mergeRules,
  needsHuman,
} from "./rules.ts";

const HEAD = "a".repeat(40);
const good: MergeFacts = {
  commit: HEAD,
  pr: { ours: true, open: true, draft: false, head: HEAD, conflict: false },
  checkedCommit: HEAD,
  github: "passed",
  mergedResultTested: false,
  checksRequired: false,
  behind: false,
  strangersThreads: [],
  approvedBefore: null,
  risk: "low",
  humanLabel: false,
  humanFiles: [],
  reviewers: { "code-review": "passed", security: "passed", qa: "passed" },
  openThreads: [],
  unresolvedOnGitHub: 0,
  unseen: 0,
  untested: [],
  doubts: [],
  mergeAgentCommit: HEAD,
};
const rules = (change: Partial<MergeFacts> = {}) =>
  mergeRules({ ...good, ...change });

describe("the merge rules", () => {
  it("let a PR merge by itself when every one holds", () => {
    expect(rules()).toEqual({ stop: [], ask: [] });
    expect(rules({ risk: "medium" })).toEqual({ stop: [], ask: [] });
    expect(rules({ github: "refused", mergedResultTested: true })).toEqual({
      stop: [],
      ask: [],
    });
  });

  it.each<[string, Partial<MergeFacts>, string]>([
    ["high risk", { risk: "high" }, "high risk"],
    ["the label for a person", { humanLabel: true }, "needs-human-review"],
    ["a risky file", { humanFiles: ["package.json"] }, "package.json"],
    ["a private finding nobody read", { unseen: 1 }, "luma status"],
    [
      "a commit after the approval, when only master was added",
      { approvedBefore: { commit: "b".repeat(40), onlyMaster: true } },
      "only today's master was added",
    ],
    [
      "any other commit after the approval",
      { approvedBefore: { commit: "b".repeat(40), onlyMaster: false } },
      "has changed since",
    ],
    ["an open thread", { openThreads: ["T2"] }, "T2"],
    [
      "a criterion QA couldn't test",
      {
        untested: ["AC-3: no camera"],
        reviewers: { ...good.reviewers, qa: "partly" },
      },
      "AC-3: no camera",
    ],
    [
      "a doubt of the merge agent",
      { doubts: ["Much bigger than the plan"] },
      "Much bigger",
    ],
  ])("ask the project owner for %s", (_, change, text) => {
    const { stop, ask } = rules(change);
    expect(stop).toEqual([]);
    expect(ask).toHaveLength(1);
    expect(ask[0]).toContain(text);
  });

  it.each<[string, Partial<MergeFacts>]>([
    [
      "the PR comes from a copy of the repository",
      { pr: { ...good.pr, ours: false } },
    ],
    ["the PR is closed", { pr: { ...good.pr, open: false } }],
    ["the PR is a draft", { pr: { ...good.pr, draft: true } }],
    ["the PR has another commit", { pr: { ...good.pr, head: "b".repeat(40) } }],
    ["there is a conflict", { pr: { ...good.pr, conflict: true } }],
    [
      "the five checks ran on another commit",
      { checkedCommit: "b".repeat(40) },
    ],
    ["GitHub's checks failed", { github: "failed" }],
    ["GitHub's checks aren't finished", { github: "pending" }],
    [
      "GitHub refused and the merged result wasn't tested",
      { github: "refused" },
    ],
    [
      "GitHub refused its checks and its rules ask for them",
      { github: "refused", mergedResultTested: true, checksRequired: true },
    ],
    ["the branch is behind and the rules forbid that", { behind: true }],
    [
      "someone else's thread is open and the rules count it",
      { strangersThreads: ["https://github.example/1"] },
    ],
    [
      "Code review didn't pass this commit",
      { reviewers: { ...good.reviewers, "code-review": "no" } },
    ],
    [
      "Security didn't pass this commit",
      { reviewers: { ...good.reviewers, security: "no" } },
    ],
    [
      "QA didn't pass this commit",
      { reviewers: { ...good.reviewers, qa: "no" } },
    ],
    ["a person's own thread is open", { unresolvedOnGitHub: 1 }],
    [
      "the merge agent looked at another commit",
      { mergeAgentCommit: "b".repeat(40) },
    ],
  ])("stop, whatever anyone approves, when %s", (_, change) => {
    expect(rules(change).stop).toHaveLength(1);
  });
});

describe("the files that need a person", () => {
  const list = readFileSync(
    path.resolve(import.meta.dirname, "../../.github/human-review-paths.txt"),
    "utf8",
  );
  const files = [
    "package.json",
    "src/lib/price.ts",
    "src/lib/supabase/admin.ts",
    "supabase/migrations/1_a.sql",
    "docs/a.md",
    "local-agents/luma",
    "packages.json",
    "src/lib/env.ts.md",
  ];
  it("are the same ones the script on GitHub finds", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "luma-paths-"));
    writeFileSync(path.join(dir, "list"), list);
    const script = path.resolve(
      import.meta.dirname,
      "../../.github/scripts/human-paths.sh",
    );
    const found = execFileSync("bash", [script, path.join(dir, "list")], {
      input: files.join("\n"),
    })
      .toString()
      .trim()
      .split("\n");
    rmSync(dir, { recursive: true });
    expect(needsHuman(list, files)).toEqual(found);
    expect(found).toHaveLength(4);
  });
  it("are all of them when the list is empty", () => {
    expect(needsHuman("# nothing\n\n", files)).toEqual(files);
  });
});

describe("GitHub's five checks", () => {
  const names = ["lint", "typecheck", "unit", "e2e", "build"];
  const run = (change: Partial<CheckRun> = {}): CheckRun => ({
    id: 2,
    name: "lint",
    app: "github-actions",
    status: "completed",
    conclusion: "success",
    refused: false,
    ...change,
  });
  const all = (change: Partial<CheckRun> = {}) =>
    names.map((name) => run({ name, ...change }));
  it("pass only when all five ran and passed", () => {
    expect(githubChecks(all())).toBe("passed");
    expect(githubChecks(all().slice(1))).toBe("pending");
    expect(githubChecks([])).toBe("pending");
  });
  it("never count a skipped job as passed", () => {
    expect(githubChecks(all({ conclusion: "skipped" }))).toBe("pending");
    expect(
      githubChecks([...all().slice(1), run({ conclusion: "skipped" })]),
    ).toBe("pending");
    expect(
      githubChecks([...all({ id: 1, conclusion: "skipped" }), ...all()]),
    ).toBe("passed");
    // A skipped run after a real one hides nothing.
    expect(
      githubChecks([
        ...all({ id: 1, conclusion: "failure" }),
        ...all({ id: 2, conclusion: "skipped" }),
      ]),
    ).toBe("failed");
  });
  it("don't count the same name from another app", () => {
    expect(githubChecks(all({ app: "someone" }))).toBe("pending");
  });
  it("tell refused from failed", () => {
    expect(githubChecks(all({ conclusion: "failure", refused: true }))).toBe(
      "refused",
    );
    expect(
      githubChecks([
        ...all({ conclusion: "failure", refused: true }).slice(1),
        run({ conclusion: "failure" }),
      ]),
    ).toBe("failed");
    expect(
      githubChecks([
        ...all().slice(1),
        run({ conclusion: "failure", refused: true }),
      ]),
    ).toBe("refused");
    for (const conclusion of ["cancelled", "timed_out", "neutral", "stale"])
      expect(githubChecks(all({ conclusion })), conclusion).toBe("failed");
  });
  it("use the newest run", () => {
    expect(
      githubChecks([
        ...all({ id: 1, conclusion: "failure" }),
        ...all({ id: 2 }),
      ]),
    ).toBe("passed");
  });
});
