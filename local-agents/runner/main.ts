import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { approvedCode } from "./approved.ts";
import { HELP, readCommand, sendCommand, status } from "./commands.ts";
import { IDLE_MS, stateDir } from "./config.ts";
import { TestDatabase } from "./database.ts";
import { ToolError } from "./exec.ts";
import { GitHub } from "./github.ts";
import { Logger } from "./log.ts";
import { Repo } from "./repo.ts";
import { DockerSandbox } from "./sandbox.ts";
import { Store } from "./store.ts";
import { readToken } from "./token.ts";
import { Worker } from "./worker.ts";

const HERE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
/** For building the runner itself. Never for real tickets. */
const DEVELOPMENT = "--development-use-this-unapproved-folder";
const APPROVED = "LUMA_APPROVED_FOLDER";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function alive(pid: string | null): boolean {
  if (!pid || Number(pid) === process.pid) return false;
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch {
    return false;
  }
}

async function start(args: string[]): Promise<void> {
  const home = stateDir();
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const repo = new Repo(home);
  await repo.init();
  const development = args.includes(DEVELOPMENT);
  if (!development && process.env[APPROVED] !== HERE) {
    // Hands over to the approved copy, so what runs is what was merged.
    const folder = await approvedCode(repo, home);
    const child = spawn(
      process.execPath,
      [
        "--disable-warning=ExperimentalWarning",
        path.join(folder, "local-agents/runner/main.ts"),
        "start",
      ],
      { stdio: "inherit", env: { ...process.env, [APPROVED]: folder } },
    );
    process.on("SIGINT", () => {});
    process.on("SIGTERM", () => child.kill("SIGTERM"));
    process.exitCode = await new Promise<number>((resolve) =>
      child.on("close", (code) => resolve(code ?? 1)),
    );
    return;
  }

  const log = new Logger(home);
  if (development)
    log.say(null, `DEVELOPMENT: using the unapproved code in ${HERE}`);
  const token = await readToken();
  const github = new GitHub();
  await github.checkAccount();
  const store = new Store(home);
  store.transaction(() => {
    if (alive(store.meta("worker")))
      throw new ToolError("The runner is already on in another window");
    store.setMeta("worker", String(process.pid));
  });
  const box = new DockerSandbox(
    repo,
    new TestDatabase(HERE, home),
    path.join(HERE, "local-agents/runner/container"),
    token,
  );
  // Keeps the Mac awake while the runner is on. Closing the lid still puts it to sleep.
  spawn("caffeinate", ["-i", "-w", String(process.pid)], {
    stdio: "ignore",
  }).on("error", () => {});
  let on = true;
  const off = () => {
    if (!on) process.exit(1);
    on = false;
    log.say(null, "Stopping. A step that was running starts again next time");
    // Ends the agent, so the current step comes back at once.
    void box.cleanUp();
  };
  process.on("SIGINT", off);
  process.on("SIGTERM", off);
  try {
    await repo.tidy();
    log.say(null, "Getting Docker ready");
    await box.prepare();
    const worker = new Worker({
      store,
      github,
      repo,
      sandbox: box,
      log,
      rules: HERE,
      home,
      secrets: [token],
      stopping: () => !on,
    });
    log.say(null, "The runner is on. Press Ctrl+C to stop it");
    while (on) if (!(await worker.tick())) await wait(IDLE_MS);
  } finally {
    store.setMeta("worker", null);
    store.close();
    await box.shutDown();
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args[0] === "start") return start(args.slice(1));
  if (!args.length || args[0] === "help") return console.log(HELP);
  const command = args[0] === "status" ? null : readCommand(args);
  const store = new Store(stateDir());
  try {
    const running = alive(store.meta("worker"));
    if (!command) return console.log(status(store, running));
    const key = sendCommand(store, command);
    if (!running)
      return console.log(
        "Saved. The runner is off, so this happens when you start it.",
      );
    // The runner may be in the middle of a step. It reads commands between steps.
    for (let i = 0; i < 10 && !store.eventResult(key); i++) await wait(500);
    console.log(
      store.eventResult(key) ??
        "Saved. The runner does this as soon as the current step is finished.",
    );
  } finally {
    store.close();
  }
}

main().catch((error: unknown) => {
  // Expected problems get a plain sentence, the rest keep their details.
  console.error(error instanceof ToolError ? error.message : error);
  process.exitCode = 1;
});
