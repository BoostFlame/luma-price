import { existsSync } from "node:fs";
import path from "node:path";

import { PROTECTED_PATHS, REPO } from "./config.ts";
import { exec, must, ToolError } from "./exec.ts";

export type Change = { status: string; path: string };

/** A push the rules don't allow. The project owner decides what to do. */
export class Refused extends Error {}

/**
 * The runner's own copy of the repository. It has no working files and never runs anything an
 * agent wrote: agents hand over git bundles, and hooks are off.
 */
export class Repo {
  readonly dir: string;
  readonly origin: string;
  readonly gh: string;

  constructor(
    home: string,
    origin = `https://github.com/${REPO}.git`,
    gh = process.env.LUMA_GH ?? "gh",
  ) {
    this.dir = path.join(home, "repo.git");
    this.origin = origin;
    this.gh = gh;
  }

  private args(args: string[], network = false): string[] {
    return [
      ...[
        "--git-dir",
        this.dir,
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "credential.helper=",
      ],
      ...[
        "-c",
        "fetch.fsckObjects=true",
        "-c",
        "transfer.fsckObjects=true",
        "-c",
        "core.quotePath=false",
      ],
      // Otherwise git starts its housekeeping in the background, and that goes on after the
      // command has ended and gets in the way of the next one. tidy() does it instead.
      ...["-c", "maintenance.auto=false", "-c", "gc.auto=0"],
      // Git streams a push over 1 MB, such as a design's screenshots, and GitHub answers that
      // with HTTP 400. Up to this size (50 MB) git sends it in one piece instead.
      ...["-c", "http.postBuffer=52428800"],
      ...(network
        ? ["-c", `credential.helper=!'${this.gh}' auth git-credential`]
        : []),
      ...args,
    ];
  }
  private env(): NodeJS.ProcessEnv {
    return {
      ...process.env,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_TERMINAL_PROMPT: "0",
    };
  }
  git(...args: string[]): Promise<string> {
    return must("git", this.args(args), { env: this.env() }).then((out) =>
      out.trim(),
    );
  }
  private network(...args: string[]): Promise<string> {
    return must("git", this.args(args, true), {
      env: this.env(),
      timeoutMs: 180_000,
    }).then((out) => out.trim());
  }
  private async ok(...args: string[]): Promise<boolean> {
    return (await exec("git", this.args(args), { env: this.env() })).code === 0;
  }

  async init(): Promise<void> {
    if (!existsSync(this.dir))
      await must("git", ["init", "-q", "--bare", this.dir]);
  }
  /** Git's own housekeeping, when there is enough to do. Waits until it is finished. */
  async tidy(): Promise<void> {
    await must(
      "git",
      this.args([
        "-c",
        "gc.auto=6700",
        "-c",
        "gc.autoDetach=false",
        "gc",
        "--auto",
        "--quiet",
      ]),
      { env: this.env(), timeoutMs: 10 * 60_000 },
    );
  }
  async fetchMaster(): Promise<string> {
    await this.network(
      "fetch",
      "-q",
      "--no-tags",
      this.origin,
      "+refs/heads/master:refs/luma/master",
    );
    return this.git("rev-parse", "refs/luma/master");
  }
  /** The branch's newest commit on GitHub, or null when it isn't there yet. */
  async fetchBranch(branch: string): Promise<string | null> {
    const listed = await this.network(
      "ls-remote",
      "--heads",
      this.origin,
      `refs/heads/${branch}`,
    );
    if (!listed) {
      if (await this.ok("rev-parse", "-q", "--verify", "refs/luma/pushed"))
        await this.git("update-ref", "-d", "refs/luma/pushed");
      return null;
    }
    await this.network(
      "fetch",
      "-q",
      "--no-tags",
      this.origin,
      `+refs/heads/${branch}:refs/luma/pushed`,
    );
    return this.git("rev-parse", "refs/luma/pushed");
  }

  /** Writes a bundle with master, the branch as pushed and the given commits. */
  async bundle(file: string, commits: string[]): Promise<void> {
    for (const [index, commit] of commits.entries())
      await this.git("update-ref", `refs/luma/bundle/${index}`, commit);
    const refs = [
      "refs/luma/master",
      ...commits.map((_, index) => `refs/luma/bundle/${index}`),
    ];
    if (await this.ok("rev-parse", "-q", "--verify", "refs/luma/pushed"))
      refs.push("refs/luma/pushed");
    await this.git("bundle", "create", "-q", file, ...refs);
  }
  /** Takes a commit out of an agent's bundle and keeps it under a name, so it isn't cleaned up. */
  async take(
    file: string,
    from: "refs/luma/export" | "HEAD",
    name: string,
  ): Promise<string> {
    await this.git(
      "fetch",
      "-q",
      "--no-tags",
      file,
      `+${from}:refs/luma/kept/${name}`,
    );
    return this.git("rev-parse", `refs/luma/kept/${name}^{commit}`);
  }
  /** Makes one commit on top of base that holds exactly these files. */
  async commitFiles(
    files: string,
    base: string,
    message: string,
    name: string,
  ): Promise<string> {
    const commit = await must(
      "git",
      this.args([
        "-c",
        "user.name=LumaPrice runner",
        "-c",
        "user.email=runner@luma-price.invalid",
        "commit-tree",
        `${files}^{tree}`,
        "-p",
        base,
        "-m",
        message,
      ]),
      { env: this.env() },
    );
    await this.git("update-ref", `refs/luma/kept/${name}`, commit.trim());
    return commit.trim();
  }

  async sameFiles(a: string, b: string): Promise<boolean> {
    return (
      (await this.git("rev-parse", `${a}^{tree}`)) ===
      (await this.git("rev-parse", `${b}^{tree}`))
    );
  }
  /** Changed files. A move counts as one deletion and one addition, so nothing hides. */
  async changes(from: string, to: string): Promise<Change[]> {
    const parts = (
      await this.git("diff", "--no-renames", "--name-status", "-z", from, to)
    )
      .split("\0")
      .filter(Boolean);
    return Array.from({ length: parts.length / 2 }, (_, i) => ({
      status: parts[i * 2] ?? "",
      path: parts[i * 2 + 1] ?? "",
    }));
  }
  /** A file's text at a commit, or null when it isn't a plain file there. */
  async file(commit: string, name: string): Promise<string | null> {
    const entry = await this.git("ls-tree", commit, "--", name);
    return entry.startsWith("100")
      ? must("git", this.args(["show", `${commit}:${name}`]), {
          env: this.env(),
        })
      : null;
  }
  /** Saves a file's bytes on the Mac. */
  async save(commit: string, name: string, to: string): Promise<void> {
    const { code, stderr } = await exec(
      "git",
      this.args(["cat-file", "blob", `${commit}:${name}`]),
      { env: this.env(), toFile: to },
    );
    if (code !== 0)
      throw new ToolError(`Couldn't read ${name}: ${stderr.slice(-300)}`);
  }
  /** Changed files that aren't plain files at a commit, such as links. */
  async notPlain(commit: string, names: string[]): Promise<string[]> {
    const plain = new Set(
      (await this.git("ls-tree", "-r", "-z", commit))
        .split("\0")
        .filter((line) => line.startsWith("100"))
        .map((line) => line.slice(line.indexOf("\t") + 1)),
    );
    return names.filter((name) => !plain.has(name));
  }
  async list(commit: string, folder: string): Promise<string[]> {
    return (
      await this.git("ls-tree", "-r", "--name-only", "-z", commit, "--", folder)
    )
      .split("\0")
      .filter(Boolean);
  }

  diff(from: string, to: string, paths: string[]): Promise<string> {
    return paths.length
      ? this.git(
          "diff",
          "--no-renames",
          from,
          to,
          "--",
          ...paths.map((p) => `:(literal)${p}`),
        )
      : Promise.resolve("");
  }
  isAncestor(old: string, commit: string): Promise<boolean> {
    return this.ok("merge-base", "--is-ancestor", old, commit);
  }
  /** Where a commit left master. A PR shows the changes since there. */
  forkPoint(commit: string): Promise<string> {
    return this.git("merge-base", commit, "refs/luma/master");
  }
  async commitsBetween(from: string, to: string): Promise<string[]> {
    return (await this.git("rev-list", `${from}..${to}`))
      .split("\n")
      .filter(Boolean);
  }
  /** Line numbers of the new file that GitHub shows in a PR, where a thread can go. */
  async shownLines(
    from: string,
    to: string,
    file: string,
  ): Promise<Set<number>> {
    const lines = new Set<number>();
    for (const [, start, count] of (await this.diff(from, to, [file])).matchAll(
      /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm,
    ))
      for (let i = 0; i < Number(count ?? 1); i++) lines.add(Number(start) + i);
    return lines;
  }
  /** Joins two commits. Null when they conflict. */
  private async join(
    first: string,
    second: string,
    message: string,
  ): Promise<string | null> {
    const merged = await exec(
      "git",
      this.args(["merge-tree", "--write-tree", "--no-messages", first, second]),
      { env: this.env() },
    );
    // 1 means a conflict. Anything else is a real problem, such as a git that is too old.
    if (merged.code === 1) return null;
    if (merged.code !== 0)
      throw new ToolError(
        `git couldn't join the ticket with master (it needs git 2.38 or newer): ${merged.stderr.slice(-300)}`,
      );
    return (
      await must(
        "git",
        this.args([
          "-c",
          "user.name=LumaPrice runner",
          "-c",
          "user.email=runner@luma-price.invalid",
          "commit-tree",
          merged.stdout.trim(),
          "-p",
          first,
          "-p",
          second,
          "-m",
          message,
        ]),
        { env: this.env() },
      )
    ).trim();
  }
  /**
   * What GitHub would get by merging a commit into master, made only here and never pushed.
   * Null when the two conflict.
   */
  async mergeResult(
    master: string,
    head: string,
    name: string,
  ): Promise<string | null> {
    const commit = await this.join(master, head, "Test of the merged result");
    if (commit) await this.git("update-ref", `refs/luma/kept/${name}`, commit);
    return commit;
  }
  /**
   * A commit that brings master into a ticket's branch. It is written down as the runner's own,
   * which is how push() tells it from a merge made by an agent. Null when the two conflict.
   */
  async addMaster(master: string, head: string): Promise<string | null> {
    const commit = await this.join(
      head,
      master,
      "Merge master into the ticket's branch",
    );
    if (commit)
      await this.git("update-ref", `refs/luma/updates/${commit}`, commit);
    return commit;
  }
  /** Commits that aren't in master, split in the runner's own merges of master and the rest. */
  async ownCommits(
    from: string,
    to: string,
  ): Promise<{ updates: string[]; work: string[] }> {
    const updates: string[] = [];
    const work: string[] = [];
    const listed = await this.git(
      "rev-list",
      `${from}..${to}`,
      "^refs/luma/master",
    );
    for (const commit of listed.split("\n").filter(Boolean))
      ((await this.ok(
        "rev-parse",
        "-q",
        "--verify",
        `refs/luma/updates/${commit}`,
      ))
        ? updates
        : work
      ).push(commit);
    return { updates, work };
  }
  /** True when the only thing that came after a commit is master, added by the runner. */
  async onlyMasterAdded(from: string, to: string): Promise<boolean> {
    if (!(await this.isAncestor(from, to))) return false;
    const { updates, work } = await this.ownCommits(from, to);
    return updates.length > 0 && !work.length;
  }

  /** Problems with an agent's commits: the branch-and-commit rules that can be read from git. */
  async commitProblems(
    base: string,
    head: string,
    issue: number,
  ): Promise<string[]> {
    const found: string[] = [];
    if (!(await this.ok("merge-base", "--is-ancestor", base, head)))
      return [
        `The commits don't build on ${base.slice(0, 7)}, where this ticket starts`,
      ];
    const seen = new Map<string, string>();
    const commits = (
      await this.git("rev-list", "--reverse", `${base}..${head}`)
    )
      .split("\n")
      .filter(Boolean);
    const form = new RegExp(
      `^(feat|fix|test|refactor|perf|style|docs|build|ci|chore)\\(#${issue}\\): \\S.*$`,
    );
    for (const commit of commits) {
      const short = commit.slice(0, 7);
      const parents =
        (await this.git("rev-list", "--parents", "-n", "1", commit)).split(" ")
          .length - 1;
      if (parents !== 1) found.push(`${short} is a merge commit`);
      const subject = await this.git("log", "-1", "--format=%s", commit);
      if (!form.test(subject) || subject.length > 72)
        found.push(
          `${short} has a message that breaks the rules: "${subject}"`,
        );
      for (const change of await this.changes(`${commit}^`, commit)) {
        const other = seen.get(change.path);
        if (other)
          found.push(
            `${change.path} is in two commits (${other} and ${short})`,
          );
        seen.set(change.path, short);
      }
    }
    return found;
  }

  /**
   * Pushes to the ticket's branch only, and only forward. Protected files need the project
   * owner's allow:pipeline label; workflow files are never pushed.
   */
  async push(
    issue: number,
    branch: string,
    head: string,
    allowPipeline: boolean,
  ): Promise<void> {
    if (
      !new RegExp(
        `^(feature|enhancement|bug|hotfix)/${issue}-[a-z0-9-]+$`,
      ).test(branch)
    )
      throw new Refused(`"${branch}" isn't a branch for ticket ${issue}`);
    const master = await this.fetchMaster();
    const pushed = await this.fetchBranch(branch);
    if (pushed === head) return;
    if (pushed && !(await this.ok("merge-base", "--is-ancestor", pushed, head)))
      throw new Refused(
        `${branch} has newer commits on GitHub, and the runner never overwrites them`,
      );
    const base = pushed ?? (await this.git("merge-base", head, master));
    // What is already in master, and the runner's own merges of it, aren't the ticket's changes.
    const { work } = await this.ownCommits(base, head);
    // Every commit is looked at, not only the end result: one could add a file and a later one remove it.
    const touched = work.length
      ? (
          await this.git(
            "log",
            "--no-walk",
            // Without -m, what a merge commit changes would not be listed.
            "-m",
            "--no-renames",
            "--format=",
            "--name-only",
            "-z",
            ...work,
          )
        )
          .split("\0")
          .map((p) => p.trim())
          .filter(Boolean)
      : [];
    const inside = (rule: string) =>
      touched.filter((p) =>
        rule.endsWith("/") ? p.startsWith(rule) : p === rule,
      );
    const workflows = inside(".github/workflows/");
    if (workflows.length)
      throw new Refused(
        `agents can't change workflow files: ${[...new Set(workflows)].join(", ")}`,
      );
    const guarded = [...new Set(PROTECTED_PATHS.flatMap(inside))];
    if (guarded.length && !allowPipeline)
      throw new Refused(
        `these files need the allow:pipeline label, added by the project owner: ${guarded.join(", ")}`,
      );
    if (
      work.length &&
      (await this.git("rev-list", "--no-walk", "--min-parents=2", ...work))
    )
      throw new Refused("only the runner may add a merge commit");
    await this.network(
      "push",
      "-q",
      this.origin,
      `${head}:refs/heads/${branch}`,
    );
  }
}
