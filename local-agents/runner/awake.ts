import { spawn, type ChildProcess } from "node:child_process";

/** Keeps the Mac awake while this program is on. Closing the lid still puts it to sleep. */
export function keepAwake(): ChildProcess {
  const helper = spawn("caffeinate", ["-i", "-w", String(process.pid)], {
    stdio: "ignore",
  });
  helper.on("error", () => {});
  // The helper waits for this program to end. Without this, this program would also wait for
  // the helper, and a stop from outside its window would never finish.
  helper.unref();
  return helper;
}
