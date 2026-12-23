import { OWNER, REPO } from "./config.ts";
import { must, ToolError } from "./exec.ts";

export type Issue = {
  number: number;
  title: string;
  body: string;
  labels: string[];
  state: string;
};
export type Comment = {
  id: number;
  author: string;
  byPerson: boolean;
  at: string;
  body: string;
};

type RawUser = { login: string; type: string } | null;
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
  async readyIssues(): Promise<Issue[]> {
    const raw = await this.pages<RawIssue>(
      `repos/${REPO}/issues?state=open&labels=ready`,
    );
    return raw.filter((i) => !i.pull_request).map(toIssue);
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
          : isOwner(c.user)
            ? "the project owner"
            : "someone else, not the project owner",
        byPerson: isOwner(c.user) && !mine,
        at: c.created_at,
        body,
      };
    });
  }
  async comment(number: number, body: string): Promise<void> {
    await must(
      this.gh,
      [
        "api",
        `repos/${REPO}/issues/${number}/comments`,
        "--method",
        "POST",
        "--input",
        "-",
      ],
      {
        input: JSON.stringify({ body }),
        timeoutMs: 60_000,
      },
    );
  }
  async openPr(branch: string): Promise<string | null> {
    const owner = REPO.split("/")[0];
    const prs = await this.api<{ html_url: string }[]>(
      `repos/${REPO}/pulls?state=open&head=${owner}:${branch}`,
    );
    return prs[0]?.html_url ?? null;
  }
  async createDraftPr(
    branch: string,
    title: string,
    body: string,
  ): Promise<string> {
    const pr = await must(
      this.gh,
      ["api", `repos/${REPO}/pulls`, "--method", "POST", "--input", "-"],
      {
        input: JSON.stringify({
          title,
          body,
          head: branch,
          base: "master",
          draft: true,
        }),
        timeoutMs: 60_000,
      },
    );
    return (JSON.parse(pr) as { html_url: string }).html_url;
  }
}

type RawIssue = {
  number: number;
  title: string;
  body: string | null;
  state: string;
  labels: { name: string }[];
  pull_request?: unknown;
};
const toIssue = (raw: RawIssue): Issue => ({
  number: raw.number,
  title: raw.title,
  body: raw.body ?? "",
  labels: raw.labels.map((l) => l.name),
  state: raw.state,
});
