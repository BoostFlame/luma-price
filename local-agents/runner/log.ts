import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

import { hideEmails, hideNetwork } from "./render.ts";

/** Plain sentences for the project owner, on screen and in logs/runner.log. */
export class Logger {
  private readonly file: string;
  private readonly quiet: boolean;
  private last = "";
  constructor(home: string, quiet = false) {
    mkdirSync(path.join(home, "logs"), { recursive: true });
    this.file = path.join(home, "logs", "runner.log");
    this.quiet = quiet;
  }
  say(issue: number | null, text: string): void {
    const safe = hideEmails(hideNetwork(text));
    const what = issue ? `Ticket ${issue}: ${safe}` : safe;
    // A problem that repeats every few minutes is written once.
    if (what === this.last) return;
    this.last = what;
    const line = `${new Date().toLocaleString("sv-SE").slice(0, 16)}  ${what}`;
    appendFileSync(this.file, `${line}\n`);
    if (!this.quiet) console.log(line);
  }
}
