// @vitest-environment node
import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** Works like a runner that is on: it does nothing until it is told to stop. */
const RUNNER = `
  import { keepAwake } from ${JSON.stringify(path.join(import.meta.dirname, "awake.ts"))};
  const helper = keepAwake();
  const on = setInterval(() => {}, 1000);
  process.on("SIGTERM", () => clearInterval(on));
  helper.on("spawn", () => console.log(helper.pid));
`;
/** Like macOS's own: stays on until the program with this number ends. */
const CAFFEINATE = `#!/bin/sh
[ "$1 $2" = "-i -w" ] || exit 1
while kill -0 "$3" 2>/dev/null; do sleep 0.1; done
`;

let folder: string;
const left: number[] = [];
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), "luma-awake-"));
  writeFileSync(path.join(folder, "caffeinate"), CAFFEINATE);
  chmodSync(path.join(folder, "caffeinate"), 0o755);
});
afterEach(() => {
  for (const pid of left.splice(0)) if (isOn(pid)) process.kill(pid, "SIGKILL");
  rmSync(folder, { recursive: true, force: true });
});
function isOn(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

it("keeps the Mac awake while the runner is on, and both end after a stop from outside", async () => {
  const runner = spawn(
    process.execPath,
    [
      "--disable-warning=ExperimentalWarning",
      "--input-type=module",
      "-e",
      RUNNER,
    ],
    {
      env: { ...process.env, PATH: `${folder}:${process.env.PATH}` },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  left.push(runner.pid!);
  const ended = vi.fn();
  runner.on("exit", ended);
  const helper = await new Promise<number>((resolve, reject) => {
    runner.stdout.once("data", (text: Buffer) => resolve(Number(text)));
    runner.once("exit", () => reject(new Error("It ended before it was on")));
  });
  left.push(helper);

  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(isOn(helper)).toBe(true);
  expect(ended).not.toHaveBeenCalled();

  runner.kill("SIGTERM");
  await vi.waitFor(() => expect(ended).toHaveBeenCalledWith(0, null), 5000);
  await vi.waitFor(() => expect(isOn(helper)).toBe(false), 5000);
}, 20_000);
