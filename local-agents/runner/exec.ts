import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";

export type ExecResult = { code: number; stdout: string; stderr: string };
export type ExecOptions = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  input?: string;
  /** Save stdout as bytes to this file instead of returning it. */
  toFile?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
};

/** A tool the runner needs (Docker, GitHub, git) failed. Not an agent's fault. */
export class ToolError extends Error {}

/** Runs a program directly, with no shell, so text from a ticket is never run as a command. */
export function exec(
  file: string,
  args: string[],
  options: ExecOptions = {},
): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      signal: options.signal,
      timeout: options.timeoutMs,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    const file_ = options.toFile ? createWriteStream(options.toFile) : null;
    if (file_) child.stdout.pipe(file_);
    else child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.stdin.on("error", () => {});
    child.stdin.end(options.input ?? "");
    child.on("error", (error) => reject(new ToolError(error.message)));
    child.on("close", (code) => {
      const result = {
        code: code ?? 1,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8"),
      };
      if (file_ && !file_.writableFinished) {
        file_.on("finish", () => resolve(result));
        file_.on("error", reject);
      } else resolve(result);
    });
  });
}

/** Same, but a failure stops the step with a readable message. */
export async function must(
  file: string,
  args: string[],
  options: ExecOptions = {},
): Promise<string> {
  const result = await exec(file, args, options);
  if (result.code !== 0)
    throw new ToolError(
      `${file} ${args.slice(0, 3).join(" ")} failed: ${(result.stderr || result.stdout).trim().slice(-800)}`,
    );
  return result.stdout;
}
