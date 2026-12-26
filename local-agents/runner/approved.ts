import { existsSync, mkdirSync, renameSync, symlinkSync } from "node:fs";
import path from "node:path";

import { must, ToolError } from "./exec.ts";
import type { Repo } from "./repo.ts";

/**
 * Copies the approved code from `master` to its own folder and installs its packages, so a
 * ticket's branch can never change the rules, the prompts or the runner that judges it.
 */
export async function approvedCode(repo: Repo, home: string): Promise<string> {
  const commit = await repo.fetchMaster();
  if (!(await repo.file(commit, "local-agents/runner/main.ts")))
    throw new ToolError(
      "The runner isn't on master yet, so there is no approved version to run. Merge its PR first",
    );
  const folder = path.join(home, "approved", commit);
  if (existsSync(folder)) return pointTo(folder);
  // Made under another name first: a half-finished copy is never mistaken for a good one.
  const unfinished = `${folder}.${process.pid}`;
  mkdirSync(unfinished, { recursive: true });
  const archive = `${unfinished}/code.tar`;
  await repo.git("archive", "--format=tar", "-o", archive, commit);
  await must("tar", ["-xf", archive, "-C", unfinished]);
  const env = {
    ...process.env,
    PATH: `${path.dirname(process.execPath)}:${process.env.PATH}`,
  };
  await must("pnpm", ["install", "--frozen-lockfile"], {
    cwd: unfinished,
    env,
    timeoutMs: 10 * 60_000,
  });
  renameSync(unfinished, folder);
  return pointTo(folder);
}

/** `approved/current` is what macOS starts at login. It always points to the newest copy. */
function pointTo(folder: string): string {
  const link = path.join(path.dirname(folder), "current");
  const made = `${link}.${process.pid}`;
  symlinkSync(path.basename(folder), made);
  renameSync(made, link);
  return folder;
}
