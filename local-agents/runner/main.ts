import { spawn } from "node:child_process";
import { mkdirSync, realpathSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

import { approvedCode } from "./approved.ts";
import {
  HELP,
  identity,
  isOn,
  readCommand,
  sendCommand,
  status,
} from "./commands.ts";
import { DASHBOARD_PORT, IDLE_MS, stateDir } from "./config.ts";
import { loginOff, loginOn } from "./dashboard/login.ts";
import { phoneOff, phoneOn } from "./dashboard/phone.ts";
import { Notifier } from "./dashboard/notify.ts";
import { qrText } from "./dashboard/qr.ts";
import { Dashboard } from "./dashboard/server.ts";
import { Keys } from "./dashboard/keys.ts";
import { TestDatabase } from "./database.ts";
import { must, ToolError } from "./exec.ts";
import { GitHub } from "./github.ts";
import { Logger } from "./log.ts";
import { clean } from "./render.ts";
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

/** Another window has it on. That isn't a problem to tell the project owner about. */
class AlreadyOn extends ToolError {}

/**
 * Hands a command over to the approved copy, so what runs is what was merged. Returns false
 * when this is that copy, or when the runner itself is being built.
 */
async function handOver(command: string, args: string[]): Promise<boolean> {
  const home = stateDir();
  mkdirSync(home, { recursive: true, mode: 0o700 });
  if (args.includes(DEVELOPMENT) || process.env[APPROVED] === HERE)
    return false;
  const repo = new Repo(home);
  await repo.init();
  const folder = await approvedCode(repo, home);
  const child = spawn(
    process.execPath,
    [
      "--disable-warning=ExperimentalWarning",
      path.join(folder, "local-agents/runner/main.ts"),
      command,
    ],
    { stdio: "inherit", env: { ...process.env, [APPROVED]: folder } },
  );
  process.on("SIGINT", () => {});
  process.on("SIGTERM", () => child.kill("SIGTERM"));
  process.exitCode = await new Promise<number>((resolve) =>
    child.on("close", (code) => resolve(code ?? 1)),
  );
  return true;
}

/** Keeps a problem for the dashboard: nobody sees this window when macOS started the runner. */
async function start(args: string[]): Promise<void> {
  const home = stateDir();
  const save = (text: string | null) => {
    const store = new Store(home);
    try {
      store.setMeta(
        "start_problem",
        text && JSON.stringify({ text: clean(text) }),
      );
    } finally {
      store.close();
    }
  };
  try {
    if (await handOver("start", args)) return;
    await run(args, home, () => save(null));
  } catch (error) {
    if (!(error instanceof AlreadyOn))
      save(error instanceof Error ? error.message : String(error));
    throw error;
  }
}

async function run(
  args: string[],
  home: string,
  started: () => void,
): Promise<void> {
  const development = args.includes(DEVELOPMENT);
  const repo = new Repo(home);
  await repo.init();
  const log = new Logger(home);
  if (development)
    log.say(null, `DEVELOPMENT: using the unapproved code in ${HERE}`);
  const token = await readToken();
  const github = new GitHub();
  await github.checkAccount();
  const store = new Store(home);
  store.transaction(() => {
    if (isOn(store))
      throw new AlreadyOn("The runner is already on in another window");
    store.setMeta("worker", identity(process.pid));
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
    started();
    log.say(null, "The runner is on. Press Ctrl+C to stop it");
    while (on) if (!(await worker.tick())) await wait(IDLE_MS);
  } finally {
    store.setMeta("worker", null);
    store.close();
    await box.shutDown();
  }
}

async function dashboard(args: string[]): Promise<void> {
  try {
    if (await handOver("dashboard", args)) return;
  } catch (error) {
    // Without internet the approved copy that macOS started is good enough to look at.
    const approved = path.join(realpathSync(stateDir()), "approved") + path.sep;
    if (!(error instanceof ToolError) || !HERE.startsWith(approved))
      throw error;
  }
  const home = stateDir();
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const store = new Store(home);
  const server = new Dashboard(home, store);
  await server.listen(DASHBOARD_PORT);
  console.log(
    "The dashboard is on. Open it with: luma open. Press Ctrl+C to stop it",
  );
  const notifier = new Notifier(store);
  let on = true;
  const off = () => (on = false);
  process.on("SIGINT", off);
  process.on("SIGTERM", off);
  let last = "";
  while (on) {
    await notifier.look().catch((error: unknown) => {
      const text = String(error);
      if (text !== last) console.error(text);
      last = text;
    });
    for (let i = 0; i < 10 && on; i++) await wait(500);
  }
  await server.close();
  store.close();
}

/** Opens the browser signed in, with a link that works once. */
async function open(): Promise<void> {
  const store = new Store(stateDir());
  try {
    const at = `http://127.0.0.1:${DASHBOARD_PORT}`;
    const up = await fetch(`${at}/style.css`).then(
      (r) => r.ok,
      () => false,
    );
    if (!up)
      throw new ToolError(
        "The dashboard is off. Start it with: luma dashboard, or with the Mac: luma login on",
      );
    const code = new Keys(stateDir()).oneTimeCode(store);
    await must("open", [`${at}/enter?code=${code}`]);
  } finally {
    store.close();
  }
}

/** Lets the project owner's own phone in, or shuts it out. The steps are in the docs. */
async function phone(what: string | undefined): Promise<void> {
  if (what !== "on" && what !== "off") throw new ToolError(HELP);
  const target = `http://127.0.0.1:${DASHBOARD_PORT}`;
  const store = new Store(stateDir());
  try {
    if (what === "off") {
      await phoneOff(store, target);
      return console.log(
        "Done. Every phone is signed out, and the address is closed.",
      );
    }
    const { link } = await phoneOn({
      store,
      keys: new Keys(stateDir()),
      port: DASHBOARD_PORT,
      target,
      confirm: yes,
    });
    console.log(
      `\n${qrText(link)}\n\nScan this with your phone's camera, with Tailscale on. It works once, for 5 minutes:\n${link}\n\nThe first time, the page can take a minute to open. For another phone, run this again. To undo it: luma phone off`,
    );
  } finally {
    store.close();
  }
}
/** Asks in this window. Without one, the answer is no. */
async function yes(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  const lines = createInterface(process.stdin, process.stdout);
  try {
    return /^y(es)?$/i.test(
      (await lines.question(`${question} (y/n) `)).trim(),
    );
  } finally {
    lines.close();
  }
}

async function login(what: string | undefined): Promise<string> {
  if (what === "off") return loginOff(stateDir());
  if (what !== "on") throw new ToolError(HELP);
  const home = stateDir();
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const repo = new Repo(home);
  await repo.init();
  console.log("Getting the approved version ready");
  await approvedCode(repo, home);
  return loginOn(home);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args[0] === "start") return start(args.slice(1));
  if (args[0] === "dashboard") return dashboard(args.slice(1));
  if (args[0] === "open") return open();
  if (args[0] === "phone") return phone(args[1]);
  if (args[0] === "login") return console.log(await login(args[1]));
  if (!args.length || args[0] === "help") return console.log(HELP);
  const command = args[0] === "status" ? null : readCommand(args);
  const store = new Store(stateDir());
  try {
    const running = isOn(store);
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
