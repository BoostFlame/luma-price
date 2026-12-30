import { OWNER, REPO } from "./config.ts";
import { must, ToolError } from "./exec.ts";
import type { CheckRun } from "./rules.ts";

export type Issue = {
  number: number;
  title: string;
  body: string;
  labels: string[];
  state: string;
  /** The repository is public, so anyone can open a ticket. */
  byOwner: boolean;
  /** Open tickets that block it, from GitHub's own list of dependencies. */
  blockedBy: number;
};
export type Comment = {
  id: number;
  author: string;
  /** Written with the project owner's account, by them or by the runner. Agents read nothing else. */
  trusted: boolean;
  byPerson: boolean;
  at: string;
  body: string;
};

type RawUser = { login: string; type: string } | null;
/** The footer Claude adds to comments it writes with the project owner's account. */
const BY_CLAUDE = /Generated (by|with) \[?Claude Code/i;
const isOwner = (user: RawUser) =>
  user?.login === OWNER && user.type === "User";

/** Marks the runner's own comments, which come from the same account as the project owner's. */
export const MARKER = /<!-- luma-runner:([^ ]+) -->/;
export const marker = (key: string) => `<!-- luma-runner:${key} -->`;

/** Everything the runner does on GitHub, through the signed-in `gh`. */
export class GitHub {
  readonly gh: string;
  constructor(gh = process.env.LUMA_GH ?? "gh") {
    this.gh = gh;
  }

  private async api<T>(path: string, ...args: string[]): Promise<T> {
    return JSON.parse(
      await must(this.gh, ["api", path, ...args], { timeoutMs: 60_000 }),
    ) as T;
  }
  /** Reads every page. `--slurp` wraps the pages in one list. */
  private async pages<T>(path: string): Promise<T[]> {
    const pages = await this.api<T[][]>(
      `${path}${path.includes("?") ? "&" : "?"}per_page=100`,
      "--paginate",
      "--slurp",
    );
    return pages.flat();
  }

  async checkAccount(): Promise<void> {
    const user = await this.api<RawUser>("user");
    if (!isOwner(user))
      throw new ToolError(
        `gh is signed in as ${user?.login}, but the runner needs ${OWNER}`,
      );
  }
  /** Every open ticket, and the numbers of all that is open: tickets and PRs. */
  async openIssues(): Promise<{ issues: Issue[]; open: Set<number> }> {
    const raw = await this.pages<RawIssue>(`repos/${REPO}/issues?state=open`);
    return {
      issues: raw.filter((i) => !i.pull_request).map(toIssue),
      open: new Set(raw.map((i) => i.number)),
    };
  }
  /** Only for a ticket the project owner chose: the label then counts as theirs. */
  async markTicketReady(number: number): Promise<void> {
    await this.send(`repos/${REPO}/issues/${number}/labels`, "POST", {
      labels: ["ready"],
    });
  }
  async issue(number: number): Promise<Issue> {
    return toIssue(await this.api<RawIssue>(`repos/${REPO}/issues/${number}`));
  }
  /** The newest time a label was added, and whether the project owner added it. */
  async labelAdded(
    number: number,
    label: string,
  ): Promise<{ id: number; at: string; byOwner: boolean } | null> {
    type Raw = {
      id: number;
      event: string;
      created_at: string;
      actor: RawUser;
      label?: { name: string };
    };
    const events = await this.pages<Raw>(
      `repos/${REPO}/issues/${number}/events`,
    );
    const last = events
      .filter((e) => e.event === "labeled" && e.label?.name === label)
      .at(-1);
    return last
      ? { id: last.id, at: last.created_at, byOwner: isOwner(last.actor) }
      : null;
  }
  async comments(number: number): Promise<Comment[]> {
    type Raw = {
      id: number;
      user: RawUser;
      created_at: string;
      body: string | null;
    };
    const raw = await this.pages<Raw>(
      `repos/${REPO}/issues/${number}/comments`,
    );
    return raw.map((c) => {
      const body = c.body ?? "";
      // Only this account's comments count: anyone can type the marker.
      const mine = isOwner(c.user) && MARKER.test(body);
      return {
        id: c.id,
        author: mine
          ? "the runner"
          : !isOwner(c.user)
            ? "someone else, not the project owner"
            : BY_CLAUDE.test(body)
              ? "a Claude session, not the project owner"
              : "the project owner",
        trusted: isOwner(c.user),
        byPerson: isOwner(c.user) && !mine && !BY_CLAUDE.test(body),
        at: c.created_at,
        body,
      };
    });
  }
  private async send<T>(
    path: string,
    method: "POST" | "PATCH" | "PUT",
    input: unknown,
  ): Promise<T> {
    return JSON.parse(
      await must(this.gh, ["api", path, "--method", method, "--input", "-"], {
        input: JSON.stringify(input),
        timeoutMs: 60_000,
      }),
    ) as T;
  }
  private async graphql<T>(
    query: string,
    variables: Record<string, unknown>,
  ): Promise<T> {
    const answer = await this.send<{ data: T; errors?: { message: string }[] }>(
      "graphql",
      "POST",
      { query, variables },
    );
    if (answer.errors?.length)
      throw new ToolError(`GitHub refused: ${answer.errors[0]?.message}`);
    return answer.data;
  }

  async comment(number: number, body: string): Promise<void> {
    await this.send(`repos/${REPO}/issues/${number}/comments`, "POST", {
      body,
    });
  }
  async openPr(
    branch: string,
  ): Promise<{ number: number; url: string } | null> {
    const owner = REPO.split("/")[0];
    const prs = await this.api<RawPr[]>(
      `repos/${REPO}/pulls?state=open&head=${owner}:${branch}`,
    );
    const pr = prs.find(isOurs);
    return pr ? { number: pr.number, url: pr.html_url } : null;
  }
  async createDraftPr(
    branch: string,
    title: string,
    body: string,
  ): Promise<{ number: number; url: string }> {
    const pr = await this.send<{ number: number; html_url: string }>(
      `repos/${REPO}/pulls`,
      "POST",
      { title, body, head: branch, base: "master", draft: true },
    );
    return { number: pr.number, url: pr.html_url };
  }
  async pr(number: number): Promise<PullRequest> {
    const raw = await this.api<RawPr>(`repos/${REPO}/pulls/${number}`);
    return {
      id: raw.node_id,
      ours: isOurs(raw),
      labels: (raw.labels ?? []).map((l) => l.name),
      open: raw.state === "open",
      merged: raw.merged,
      draft: raw.draft,
      mergeable: raw.mergeable,
      url: raw.html_url,
      head: raw.head.sha,
    };
  }
  async editPr(
    number: number,
    change: { title?: string; body?: string },
  ): Promise<void> {
    await this.send(`repos/${REPO}/pulls/${number}`, "PATCH", change);
  }
  async markReady(id: string): Promise<void> {
    await this.graphql(
      "mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { clientMutationId } }",
      { id },
    );
  }
  async toDraft(id: string): Promise<void> {
    await this.graphql(
      "mutation($id: ID!) { convertPullRequestToDraft(input: { pullRequestId: $id }) { clientMutationId } }",
      { id },
    );
  }
  /**
   * Merges only if the PR still ends in exactly this commit. Returns GitHub's reason when it
   * refuses, because trying the same again wouldn't help.
   */
  async merge(number: number, sha: string): Promise<string | null> {
    try {
      await this.send(`repos/${REPO}/pulls/${number}/merge`, "PUT", {
        sha,
        merge_method: "merge",
      });
      return null;
    } catch (error) {
      if (
        error instanceof ToolError &&
        /HTTP (405|409|422)/.test(error.message)
      )
        return error.message;
      throw error;
    }
  }
  /** What GitHub enforces on master right now. A private repository on the free plan has no rules. */
  async masterRules(): Promise<MasterRules> {
    type Raw = {
      type: string;
      parameters?: {
        required_review_thread_resolution?: boolean;
        strict_required_status_checks_policy?: boolean;
        required_status_checks?: unknown[];
      };
    };
    let raw: Raw[] = [];
    try {
      raw = await this.pages<Raw>(`repos/${REPO}/rules/branches/master`);
    } catch (error) {
      if (
        !(error instanceof ToolError) ||
        !/Upgrade to GitHub/.test(error.message)
      )
        throw error;
    }
    const any = (test: (p: NonNullable<Raw["parameters"]>) => unknown) =>
      raw.some((r) => r.parameters && test(r.parameters));
    return {
      checks: any((p) => p.required_status_checks?.length),
      upToDate: any((p) => p.strict_required_status_checks_policy),
      threads: any((p) => p.required_review_thread_resolution),
    };
  }

  /** Threads the project owner's account started, with the key of the runner's own ones. */
  async threads(number: number): Promise<GitHubThread[]> {
    return (await this.allThreads(number)).filter((t) => t.byOwner);
  }
  /**
   * Every thread that isn't resolved. On a public repository anyone can start one, and GitHub
   * counts those too. Of someone else's only the link is given, never the text.
   */
  async unresolved(
    number: number,
  ): Promise<{ mine: number; strangers: string[] }> {
    const open = (await this.allThreads(number)).filter((t) => !t.resolved);
    return {
      mine: open.filter((t) => t.byOwner).length,
      strangers: open.filter((t) => !t.byOwner).map((t) => t.url),
    };
  }
  private async allThreads(
    number: number,
  ): Promise<(GitHubThread & { byOwner: boolean; url: string })[]> {
    type Page = {
      repository: {
        pullRequest: {
          reviewThreads: {
            nodes: {
              id: string;
              isResolved: boolean;
              comments: {
                nodes: {
                  databaseId: number;
                  url: string;
                  body: string;
                  author: { login: string } | null;
                }[];
              };
            }[];
            pageInfo: { hasNextPage: boolean; endCursor: string | null };
          };
        };
      };
    };
    const [owner, name] = REPO.split("/");
    const all: Page["repository"]["pullRequest"]["reviewThreads"]["nodes"] = [];
    let after: string | null = null;
    do {
      const page: Page = await this.graphql<Page>(
        "query($owner: String!, $name: String!, $number: Int!, $after: String) { repository(owner: $owner, name: $name) { pullRequest(number: $number) { reviewThreads(first: 100, after: $after) { nodes { id isResolved comments(first: 1) { nodes { databaseId url body author { login } } } } pageInfo { hasNextPage endCursor } } } } }",
        { owner, name, number, after },
      );
      const threads = page.repository.pullRequest.reviewThreads;
      all.push(...threads.nodes);
      after = threads.pageInfo.hasNextPage ? threads.pageInfo.endCursor : null;
    } while (after);
    return all.map((t) => {
      const first = t.comments.nodes[0];
      return {
        id: t.id,
        commentId: first?.databaseId ?? 0,
        resolved: t.isResolved,
        key: MARKER.exec(first?.body ?? "")?.[1] ?? null,
        byOwner: first?.author?.login === OWNER,
        url: first?.url ?? "a thread without a link",
      };
    });
  }
  /** Keys of the runner's own comments inside threads, replies included. */
  async threadCommentKeys(number: number): Promise<Set<string>> {
    const raw = await this.pages<{ user: RawUser; body: string | null }>(
      `repos/${REPO}/pulls/${number}/comments`,
    );
    return new Set(
      raw.flatMap((c) =>
        isOwner(c.user) ? (MARKER.exec(c.body ?? "")?.[1] ?? []) : [],
      ),
    );
  }
  /** Starts a thread on a line, or on the whole file when GitHub doesn't take the line. */
  async startThread(
    number: number,
    body: string,
    commit: string,
    path: string,
    line: number | null,
  ): Promise<void> {
    const at = { body, commit_id: commit, path };
    const send = (place: object) =>
      this.send(`repos/${REPO}/pulls/${number}/comments`, "POST", {
        ...at,
        ...place,
      });
    if (line !== null)
      try {
        return void (await send({ line, side: "RIGHT" }));
      } catch (error) {
        if (!(error instanceof ToolError) || !error.message.includes("422"))
          throw error;
      }
    await send({ subject_type: "file" });
  }
  async reply(number: number, commentId: number, body: string): Promise<void> {
    await this.send(
      `repos/${REPO}/pulls/${number}/comments/${commentId}/replies`,
      "POST",
      { body },
    );
  }
  async setResolved(id: string, resolved: boolean): Promise<void> {
    const name = resolved ? "resolveReviewThread" : "unresolveReviewThread";
    await this.graphql(
      `mutation($id: ID!) { ${name}(input: { threadId: $id }) { clientMutationId } }`,
      { id },
    );
  }

  /** The project owner's tickets, open or closed, so duplicates can be found. */
  async tickets(): Promise<Issue[]> {
    const raw = await this.pages<RawIssue>(`repos/${REPO}/issues?state=all`);
    return raw
      .filter((i) => !i.pull_request)
      .map(toIssue)
      .filter((i) => i.byOwner);
  }
  /** Creates a ticket once: a second call with the same key finds the first one. Never `ready`. */
  async createTicket(
    key: string,
    title: string,
    body: string,
    labels: string[],
  ): Promise<number> {
    const there = (await this.tickets()).find(
      (i) => MARKER.exec(i.body)?.[1] === key,
    );
    if (there) return there.number;
    const known = new Set(
      (await this.pages<{ name: string }>(`repos/${REPO}/labels`)).map(
        (l) => l.name,
      ),
    );
    const made = await this.send<{ number: number }>(
      `repos/${REPO}/issues`,
      "POST",
      {
        title,
        body: `${body}\n\n${marker(key)}`,
        labels: labels.filter((l) => known.has(l) && l !== "ready"),
      },
    );
    return made.number;
  }

  /** The checks GitHub ran on a commit. A job that never started has no steps and no machine. */
  async checkRuns(sha: string): Promise<CheckRun[]> {
    type Raw = {
      id: number;
      name: string;
      status: string;
      conclusion: string | null;
      app: { slug: string } | null;
    };
    const { check_runs } = await this.api<{ check_runs: Raw[] }>(
      `repos/${REPO}/commits/${sha}/check-runs?per_page=100`,
    );
    return Promise.all(
      check_runs.map(async (raw) => {
        const app = raw.app?.slug ?? "";
        const refused =
          app === "github-actions" &&
          raw.conclusion === "failure" &&
          (await this.neverStarted(raw.id));
        return {
          id: raw.id,
          name: raw.name,
          app,
          status: raw.status,
          conclusion: raw.conclusion,
          refused,
        };
      }),
    );
  }
  private async neverStarted(id: number): Promise<boolean> {
    const job = await this.api<{ steps?: unknown[]; runner_id: number | null }>(
      `repos/${REPO}/actions/jobs/${id}`,
    );
    if (job.steps?.length !== 0 || job.runner_id) return false;
    const notes = await this.api<{ message: string }[]>(
      `repos/${REPO}/check-runs/${id}/annotations`,
    );
    return notes.some((n) => /job was not started because/i.test(n.message));
  }
}

type GitHubThread = {
  id: string;
  commentId: number;
  resolved: boolean;
  key: string | null;
};
export type MasterRules = {
  /** The checks must pass on GitHub. */
  checks: boolean;
  /** A branch must hold all of master before it merges. */
  upToDate: boolean;
  /** Every thread must be resolved, whoever started it. */
  threads: boolean;
};
export type PullRequest = {
  id: string;
  ours: boolean;
  labels: string[];
  open: boolean;
  merged: boolean;
  draft: boolean;
  mergeable: boolean | null;
  url: string;
  head: string;
};

type RawPr = {
  node_id: string;
  number: number;
  state: string;
  merged: boolean;
  draft: boolean;
  mergeable: boolean | null;
  html_url: string;
  labels?: { name: string }[];
  user: RawUser;
  head: { sha: string; repo: { full_name: string } | null };
};
/** Opened by the project owner's account, from a branch of this repository and not of a copy. */
const isOurs = (pr: RawPr) =>
  isOwner(pr.user) &&
  pr.head.repo?.full_name.toLowerCase() === REPO.toLowerCase();
type RawIssue = {
  number: number;
  title: string;
  body: string | null;
  state: string;
  labels: { name: string }[];
  user?: RawUser;
  pull_request?: unknown;
  issue_dependencies_summary?: { blocked_by: number };
};
const toIssue = (raw: RawIssue): Issue => ({
  number: raw.number,
  title: raw.title,
  body: raw.body ?? "",
  labels: raw.labels.map((l) => l.name),
  state: raw.state,
  byOwner: isOwner(raw.user ?? null),
  blockedBy: raw.issue_dependencies_summary?.blocked_by ?? 0,
});
