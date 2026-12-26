import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { must, exec, ToolError } from "../exec.ts";

const PARTS = [
  { name: "runner", command: "start" },
  { name: "dashboard", command: "dashboard" },
] as const;
const label = (name: string) => `com.lumaprice.agents.${name}`;
const xml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** What macOS reads at login. Both start the approved copy, never the project folder. */
export function agentFiles(home: string): { name: string; text: string }[] {
  const luma = path.join(home, "approved/current/local-agents/luma");
  return PARTS.map(({ name, command }) => ({
    name: `${label(name)}.plist`,
    text: `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${label(name)}</string>
  <key>ProgramArguments</key>
  <array><string>/bin/bash</string><string>${xml(luma)}</string><string>${command}</string></array>
  <key>EnvironmentVariables</key>
  <dict><key>LUMA_AGENTS_HOME</key><string>${xml(home)}</string></dict>
  <key>RunAtLoad</key><true/>
  <!-- Starts it again after a problem, but not after it was turned off. -->
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>60</integer>
  <key>ExitTimeOut</key><integer>60</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>/dev/null</string>
  <key>StandardErrorPath</key><string>${xml(path.join(home, "logs/login.log"))}</string>
</dict>
</plist>
`,
  }));
}

const folder = () => path.join(homedir(), "Library/LaunchAgents");
const domain = () => `gui/${process.getuid?.()}`;

export async function loginOn(home: string): Promise<string> {
  if (process.platform !== "darwin")
    throw new ToolError("Starting at login only works on a Mac");
  if (!existsSync(path.join(home, "approved/current/local-agents/luma")))
    throw new ToolError("There is no approved copy of the runner yet");
  mkdirSync(folder(), { recursive: true });
  mkdirSync(path.join(home, "logs"), { recursive: true });
  for (const { name, text } of agentFiles(home)) {
    const file = path.join(folder(), name);
    await exec("launchctl", [
      "bootout",
      `${domain()}/${path.parse(name).name}`,
    ]);
    writeFileSync(file, text);
    await must("launchctl", ["bootstrap", domain(), file]);
  }
  return "Done. The runner and the dashboard are on, and start each time you sign in to this Mac.\nOpen the dashboard with: luma open. To undo this: luma login off";
}

export async function loginOff(home: string): Promise<string> {
  for (const { name } of agentFiles(home)) {
    await exec("launchctl", [
      "bootout",
      `${domain()}/${path.parse(name).name}`,
    ]);
    rmSync(path.join(folder(), name), { force: true });
  }
  return "Done. Both are off, and nothing starts by itself any more. Progress is kept.";
}
