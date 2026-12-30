import { isOn, NEEDS_OWNER } from "../commands.ts";
import { exec } from "../exec.ts";
import type { Step, Store, Ticket } from "../store.ts";

/** A restart of the runner takes less than this. */
const STUCK_MS = 3 * 60_000;
const ASKS: Partial<Record<Step, string>> = {
  design_approval: "has a design for you to look at",
  answers: "has questions for you",
  approval: "has a plan for you to approve",
  merge_approval: "waits for you to approve the merge",
  needs_owner: "stopped and needs you to look",
};

/** The text goes in as an argument, so it is never run as a script. */
export const macNotification = async (text: string): Promise<void> => {
  await exec("osascript", [
    "-e",
    "on run argv",
    "-e",
    'display notification (item 1 of argv) with title "LumaPrice agents" sound name "Glass"',
    "-e",
    "end run",
    text,
  ]);
};

/**
 * Tells about each thing once. The texts are fixed and hold only a ticket's number, because
 * they can show on a locked screen.
 */
export class Notifier {
  private readonly store: Store;
  private readonly send: (text: string) => Promise<void>;
  private readonly now: () => number;
  constructor(
    store: Store,
    send: (text: string) => Promise<void> = macNotification,
    now: () => number = Date.now,
  ) {
    this.store = store;
    this.send = send;
    this.now = now;
  }

  async look(): Promise<void> {
    const { store } = this;
    // What was merged before the first look isn't news.
    const first = store.tellOnce("first look");
    for (const ticket of store.tickets()) {
      const { issue, step } = ticket;
      const key = `${issue}:${ticket.seq}`;
      if (NEEDS_OWNER.includes(step)) await this.tell(key, asks(ticket));
      if (step === "merged")
        if (first) store.tellOnce(key);
        else await this.tell(key, `Ticket ${issue} is merged`);
    }
    for (const { issue, thread } of store.urgent())
      await this.tell(
        `urgent:${issue}:${thread.key}`,
        `Urgent: something was found while working on ticket ${issue}`,
      );
    const paused = store.meta("paused");
    await this.lasting(
      "paused",
      paused !== null && paused !== "Paused by the project owner",
      "The runner is paused and needs you to fix something",
    );
    // Turning the runner off isn't a problem, and a restart takes a moment.
    await this.lasting(
      "failed",
      store.meta("start_problem") !== null,
      "The runner can’t start",
      STUCK_MS,
    );
    await this.lasting(
      "ended",
      store.meta("worker") !== null && !isOn(store),
      "The runner stopped by itself",
      STUCK_MS,
    );
  }

  /** Tells once about something that lasts, and again only when it ended and came back. */
  private async lasting(name: string, on: boolean, text: string, after = 0) {
    const { store } = this;
    const key = `since:${name}`;
    if (!on) return store.setMeta(key, null);
    const saved = store.meta(key) ?? String(this.now());
    const told = saved === "told";
    const due = !told && this.now() - Number(saved) >= after;
    store.setMeta(key, due ? "told" : saved);
    if (due) await this.send(`${text}. Open the dashboard`);
  }

  private async tell(key: string, text: string) {
    if (this.store.tellOnce(key))
      await this.send(`${text}. Open the dashboard`);
  }
}
const asks = (t: Ticket) => `Ticket ${t.issue} ${ASKS[t.step]}`;
