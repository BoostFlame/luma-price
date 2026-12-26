/** The five checks every PR needs, by the names they have on GitHub. */
export const CHECK_NAMES = [
  "lint",
  "typecheck",
  "unit",
  "e2e",
  "build",
] as const;
export type Reviewer = "code-review" | "security" | "qa";
export const REVIEWERS: readonly Reviewer[] = ["code-review", "security", "qa"];
export const REVIEWER_NAMES: Record<Reviewer, string> = {
  "code-review": "Code review",
  security: "Security",
  qa: "QA",
};
export type Risk = "low" | "medium" | "high";
export const RISKS: readonly Risk[] = ["low", "medium", "high"];
export const highest = (...risks: Risk[]): Risk =>
  RISKS.findLast((r) => risks.includes(r)) ?? "low";

/** Changed files on the approved list of files that need a person. Same rules as human-paths.sh. */
export function needsHuman(list: string, files: string[]): string[] {
  const patterns = list
    .split("\n")
    .map((line) => line.replace(/#.*/, "").trim())
    .filter(Boolean);
  // An empty list is a mistake, so everything needs a person.
  if (!patterns.length) return files;
  return files.filter((file) =>
    patterns.some((p) => (p.endsWith("/") ? file.startsWith(p) : file === p)),
  );
}

export type CheckRun = {
  id: number;
  name: string;
  app: string;
  status: string;
  conclusion: string | null;
  /** GitHub never started it, because of billing or free minutes. */
  refused: boolean;
};
export type GitHubResult = "passed" | "failed" | "refused" | "pending";

/** The newest real run of each check. A skipped job ran nothing, so it counts as not there. */
export function newestRuns(runs: CheckRun[]): Map<string, CheckRun> {
  const newest = new Map<string, CheckRun>();
  for (const run of runs) {
    if (run.app !== "github-actions" || run.conclusion === "skipped") continue;
    if (run.id > (newest.get(run.name)?.id ?? 0)) newest.set(run.name, run);
  }
  return newest;
}
export function githubChecks(runs: CheckRun[]): GitHubResult {
  const newest = newestRuns(runs);
  const results = CHECK_NAMES.map((name): GitHubResult => {
    const run = newest.get(name);
    if (!run || run.status !== "completed") return "pending";
    if (run.conclusion === "success") return "passed";
    return run.conclusion === "failure" && run.refused ? "refused" : "failed";
  });
  return (
    (["failed", "pending", "refused"] as const).find((r) =>
      results.includes(r),
    ) ?? "passed"
  );
}

/** The MacBook's checks can't stand in when GitHub itself demands its own. */
export const CHECKS_BLOCKED =
  "GitHub didn't start its checks, and its rules on master ask for them. GitHub blocks this merge until its checks run, and the MacBook's checks can't replace them. See why under the PR's checks, and run them again there";

export type MergeFacts = {
  /** The exact commit to merge. */
  commit: string;
  pr: {
    ours: boolean;
    open: boolean;
    draft: boolean;
    head: string;
    conflict: boolean;
  };
  /** The commit the runner's own five checks passed on. */
  checkedCommit: string | undefined;
  github: GitHubResult;
  /** The five checks passed on this commit joined with today's master. */
  mergedResultTested: boolean;
  /** GitHub's rules on master ask for its own checks. */
  checksRequired: boolean;
  /** Master has something the branch lacks, and GitHub's rules forbid that. */
  behind: boolean;
  /** Links to open threads by others, when GitHub's rules count them. */
  strangersThreads: string[];
  /** An approval the project owner gave for an earlier commit. */
  approvedBefore: { commit: string; onlyMaster: boolean } | null;
  risk: Risk;
  humanLabel: boolean;
  humanFiles: string[];
  /** "partly": QA looked and found no bug, but couldn't test everything. */
  reviewers: Record<Reviewer, "passed" | "partly" | "no">;
  openThreads: string[];
  /** Threads still open on GitHub, such as one a person started. */
  unresolvedOnGitHub: number;
  /** Findings kept on the Mac that the project owner hasn't seen. */
  unseen: number;
  untested: string[];
  doubts: string[];
  mergeAgentCommit: string | undefined;
};

/**
 * Decides about one exact commit. `stop`: it can't merge, whoever approves. `ask`: the project
 * owner has to approve. Both empty: it merges by itself.
 */
export function mergeRules(facts: MergeFacts): {
  stop: string[];
  ask: string[];
} {
  const stop: string[] = [];
  const ask: string[] = [];
  if (!facts.pr.ours)
    stop.push(
      "The PR isn't from the project owner's account and this repository",
    );
  if (!facts.pr.open) stop.push("The PR is closed");
  if (facts.pr.draft) stop.push("The PR is still a draft");
  if (facts.pr.head !== facts.commit) stop.push("The PR has a newer commit");
  if (facts.pr.conflict) stop.push("The PR has a conflict with master");
  if (facts.checkedCommit !== facts.commit)
    stop.push("The five checks didn't pass on this commit");
  if (facts.github === "failed") stop.push("GitHub's checks ran and failed");
  if (facts.github === "pending") stop.push("GitHub's checks aren't finished");
  if (facts.github === "refused" && facts.checksRequired)
    stop.push(CHECKS_BLOCKED);
  else if (facts.github === "refused" && !facts.mergedResultTested)
    stop.push(
      "GitHub didn't start its checks, and the result of merging into today's master wasn't tested",
    );
  for (const reviewer of REVIEWERS)
    if (facts.reviewers[reviewer] === "no")
      stop.push(`${REVIEWER_NAMES[reviewer]} didn't pass this commit`);
  if (facts.unresolvedOnGitHub) stop.push("A thread on the PR isn't resolved");
  if (facts.behind) stop.push("The branch doesn't hold today's master yet");
  if (facts.strangersThreads.length)
    stop.push(
      `Someone else started a thread on the PR, and GitHub blocks the merge while it is open. No agent has read it. Read it, and resolve it on GitHub: ${facts.strangersThreads.join(", ")}`,
    );
  if (facts.mergeAgentCommit !== facts.commit)
    stop.push("The merge agent didn't look at this commit");

  if (facts.approvedBefore) {
    const { commit, onlyMaster } = facts.approvedBefore;
    ask.push(
      onlyMaster
        ? `You approved commit ${commit.slice(0, 7)}. Since then only today's master was added to the branch, and an approval counts for one commit only`
        : `The PR has changed since you approved commit ${commit.slice(0, 7)}`,
    );
  }
  if (facts.risk === "high") ask.push("The ticket is high risk");
  if (facts.humanLabel)
    ask.push("The ticket or the PR has the needs-human-review label");
  if (facts.humanFiles.length)
    ask.push(
      `It changes files that need a person: ${facts.humanFiles.join(", ")}`,
    );
  if (facts.openThreads.length)
    ask.push(`Findings are still open: ${facts.openThreads.join(", ")}`);
  if (facts.untested.length)
    ask.push(`QA couldn't test everything: ${facts.untested.join("; ")}`);
  if (facts.unseen)
    ask.push(
      "There is a private finding to read first, on the MacBook: luma status",
    );
  ask.push(...facts.doubts);
  return { stop, ask };
}
