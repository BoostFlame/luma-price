import { POLL_MS, TROUBLE_MS, UNKNOWN_LIMIT_MS } from "./config.ts";
import { ToolError } from "./exec.ts";
import { type Comment, marker, MARKER } from "./github.ts";
import { clean, readAnswers } from "./render.ts";
import { Refused } from "./repo.ts";
import { type Context, Paused, Steps } from "./steps.ts";
import { type InboxEvent, type Ticket, WORKING } from "./store.ts";

/** The key of a comment the runner posted itself, or null for anyone else's. */
const ownKey = (comment: Comment) =>
  comment.author === "the runner"
    ? (MARKER.exec(comment.body)?.[1] ?? null)
    : null;

/** Handles everything in order, one thing at a time. */
export class Worker {
  private readonly c: Context;
  private readonly steps: Steps;

  constructor(context: Context) {
    this.c = context;
    this.steps = new Steps(context);
  }

  /** One round. Returns false when there was nothing to do. */
  async tick(): Promise<boolean> {
    const { store, log } = this.c;
    try {
      await this.sendPosts();
      const next = store.timer("poll");
      if (!next || next.due <= store.now()) {
        await this.poll();
        store.setTimer("poll", store.now() + POLL_MS, "look at GitHub");
      }
    } catch (error) {
      if (!(error instanceof ToolError)) throw error;
      // What wasn't sent stays in the outbox. The commands on the Mac still work without GitHub.
      store.setTimer("poll", store.now() + POLL_MS, "look at GitHub");
      log.say(
        null,
        `GitHub can't be reached, trying again soon: ${error.message.split("\n")[0]}`,
      );
    }
    this.handleEvents();
    if (
      store.meta("paused") ||
      this.waiting("limit") ||
      this.waiting("trouble")
    )
      return false;
    const ticket = this.pick();
    if (!ticket) return false;
    await this.work(ticket);
    return true;
  }

  private waiting(name: string): boolean {
    const { store, log } = this.c;
    const timer = store.timer(name);
    if (!timer) return false;
    if (timer.due > store.now()) return true;
    store.clearTimer(name);
    if (name === "limit")
      log.say(null, "The Claude limit has reset, so work goes on");
    return false;
  }

  /** The ticket in progress, or the oldest ready one that isn't waiting for a person. */
  pick(): Ticket | null {
    const { store } = this.c;
    const able = store.tickets().filter((t) => WORKING.includes(t.step));
    const current = able.find((t) => String(t.issue) === store.meta("current"));
    const next = current ?? able[0] ?? null;
    store.setMeta("current", next ? String(next.issue) : null);
    return next;
  }

  private async work(ticket: Ticket): Promise<void> {
    const { store, log } = this.c;
    const stop = new AbortController();
    const watch = setInterval(() => {
      if (store.openEvents("stop", ticket.issue).length) stop.abort();
    }, 1000);
    const counter = `trouble:${ticket.issue}:${ticket.seq}`;
    try {
      await this.steps.advance(ticket, stop.signal);
      store.setMeta(counter, null);
    } catch (error) {
      // A stop command ends the run. The event itself is handled in the next round.
      if (stop.signal.aborted || this.c.stopping?.())
        return this.c.sandbox.cleanUp();
      if (error instanceof Paused) {
        if (error.needsOwner)
          store.setMeta(
            "paused",
            `${error.message}. Save a new token (see docs/workflow/local-agents.md), then run \`luma resume\``,
          );
        else {
          // A minute later than the reset, so the first try doesn't come too early.
          const due = (error.until ?? store.now() + UNKNOWN_LIMIT_MS) + 60_000;
          store.setTimer("limit", due, error.message);
          log.say(
            null,
            `The Claude plan limit is reached. Work goes on by itself at ${new Date(due).toLocaleString("sv-SE").slice(0, 16)}`,
          );
        }
        return;
      }
      if (error instanceof Refused)
        return this.steps.askOwner(
          ticket,
          `The push was refused: ${error.message}`,
        );
      if (!(error instanceof ToolError)) throw error;
      const count = Number(store.meta(counter) ?? 0) + 1;
      if (count >= 3) {
        store.setMeta(counter, null);
        return this.steps.askOwner(
          ticket,
          `A tool the runner needs failed 3 times: ${error.message}`,
        );
      }
      store.setMeta(counter, String(count));
      store.setTimer(
        "trouble",
        store.now() + TROUBLE_MS,
        clean(error.message, this.c.secrets),
      );
      log.say(
        ticket.issue,
        `a tool failed, trying again in 5 minutes: ${clean(error.message, this.c.secrets).split("\n")[0]}`,
      );
    } finally {
      clearInterval(watch);
    }
  }

  /** Posts what is queued. Looks for its own marker first, so a crash never posts twice. */
  async sendPosts(): Promise<void> {
    const { store, github } = this.c;
    for (const row of store.unsent()) {
      const there = (await github.comments(row.issue)).some(
        (c) => ownKey(c) === row.key,
      );
      if (!there) {
        await github.comment(row.issue, `${row.body}\n\n${marker(row.key)}`);
        this.c.at?.("posted");
      }
      store.markSent(row.key);
    }
  }

  /** Turns what's new on GitHub into events. */
  async poll(): Promise<void> {
    const { store, github, log } = this.c;
    for (const issue of await github.readyIssues()) {
      const added = await github.labelAdded(issue.number, "ready");
      if (!added) continue;
      if (added.byOwner)
        store.addEvent(
          `ready:${issue.number}:${added.id}`,
          "ready",
          issue.number,
          { title: issue.title, labels: issue.labels, at: added.at },
        );
      else if (
        store.addEvent(
          `not-owner:${issue.number}:${added.id}`,
          "ignored",
          issue.number,
        )
      )
        log.say(
          issue.number,
          "was marked ready by someone other than the project owner, so it is ignored",
        );
    }
    for (const ticket of store.tickets().filter((t) => t.step === "answers")) {
      const round = store.questions(ticket.issue).at(-1)?.round;
      const comments = await github.comments(ticket.issue);
      const asked = comments.find(
        (c) => ownKey(c) === `${ticket.issue}:questions:${round}`,
      );
      if (!asked) continue;
      for (const comment of comments)
        if (comment.byPerson && comment.id > asked.id)
          store.addEvent(`comment:${comment.id}`, "answer", ticket.issue, {
            text: comment.body,
            onTicket: true,
          });
    }
  }

  handleEvents(): void {
    const { store } = this.c;
    for (const event of store.openEvents())
      store.transaction(() => store.closeEvent(event.id, this.handle(event)));
  }

  private handle(event: InboxEvent): string {
    const { store, log } = this.c;
    const text =
      typeof event.payload.text === "string" ? event.payload.text : "";
    if (event.type === "pause") {
      store.setMeta("paused", "Paused by the project owner");
      return "Paused. The step that was running is finished first";
    }
    if (event.type === "resume") {
      store.setMeta("paused", null);
      return "Working again";
    }
    if (event.type === "ignored" || event.issue === null) return "ignored";
    const ticket = store.ticket(event.issue);
    if (event.type === "ready") {
      const { title, labels, at } = event.payload as {
        title: string;
        labels: string[];
        at: string;
      };
      if (!ticket) store.addTicket(event.issue, title, labels, at);
      else if (ticket.step === "stopped") store.restart(event.issue, at);
      else return "already known";
      log.say(event.issue, `is ready: ${title}`);
      return "added";
    }
    if (!ticket) return `Ticket ${event.issue} isn't in the runner`;
    if (event.type === "answer")
      return this.answer(
        ticket,
        text,
        event.payload.onTicket === true,
        event.id,
      );
    if (event.type === "approve")
      return this.approve(ticket, Number(event.payload.version));
    if (event.type === "changes") {
      if (ticket.step !== "approval" && ticket.step !== "needs_owner")
        return `Ticket ${ticket.issue} isn't waiting for you, so the plan can't change now. Stop it first`;
      if (!store.latestPlan(ticket.issue))
        return `Ticket ${ticket.issue} has no plan yet`;
      store.post(
        `${ticket.issue}:changes:${event.id}`,
        ticket.issue,
        clean(`The project owner asked for a change to the plan:\n\n${text}`),
      );
      store.move(ticket, "architect", {
        note: `The project owner asked for this change: ${text}`,
      });
      return "The architect will write a new version";
    }
    if (event.type === "stop") {
      if (ticket.step === "stopped")
        return `Ticket ${ticket.issue} is already stopped`;
      store.post(
        `${ticket.issue}:stop:${event.id}`,
        ticket.issue,
        "The project owner stopped this ticket. To start it again, remove the `ready` label and add it again.",
      );
      store.move(ticket, "stopped", { note: "Stopped by the project owner" });
      log.say(ticket.issue, "stopped by the project owner");
      return "Stopped";
    }
    if (event.type === "retry") {
      if (ticket.step !== "needs_owner")
        return `Ticket ${ticket.issue} isn't stopped on a problem`;
      store.move(ticket, ticket.data.retryStep ?? "architect");
      return "Trying again";
    }
    return "unknown";
  }

  private answer(
    ticket: Ticket,
    text: string,
    onTicket: boolean,
    eventId: number,
  ): string {
    const { store, log } = this.c;
    const open = store.openQuestions(ticket.issue);
    if (ticket.step !== "answers" || !open.length)
      return `Ticket ${ticket.issue} has no open questions`;
    const answers = readAnswers(text, open);
    for (const question of open) {
      const answer = answers.get(question.number);
      if (answer) store.answer(ticket.issue, question, answer);
    }
    // Answers given on the Mac are copied to the ticket, so it holds the whole story.
    if (!onTicket && answers.size)
      store.post(
        `${ticket.issue}:answers:${eventId}`,
        ticket.issue,
        clean(
          `The project owner answered:\n\n${open
            .filter((q) => answers.has(q.number))
            .map(
              (q) =>
                `${q.number}. ${q.question}\n   Answer: ${answers.get(q.number)}`,
            )
            .join("\n")}`,
        ),
      );
    const left = store.openQuestions(ticket.issue).map((q) => q.number);
    if (left.length) {
      if (answers.size)
        store.post(
          `${ticket.issue}:left:${eventId}`,
          ticket.issue,
          `Thanks. Still open: question ${left.join(", ")}. The plan waits for ${left.length === 1 ? "it" : "them"}.`,
        );
      return answers.size
        ? `Saved. Still open: question ${left.join(", ")}`
        : 'No answer found. Write "1: your answer" or "OK to all"';
    }
    store.move(ticket, "architect", { note: ticket.note });
    log.say(ticket.issue, "all questions are answered");
    return "All questions are answered. The architect goes on";
  }

  private approve(ticket: Ticket, version: number): string {
    const { store, log } = this.c;
    const latest = store.latestPlan(ticket.issue)?.version;
    if (ticket.step !== "approval")
      return `Ticket ${ticket.issue} has no plan waiting for approval`;
    if (version !== latest)
      return `Not approved: v${version} isn't the newest plan. Read v${latest} on the ticket, then approve that one`;
    store.approve(ticket.issue, version);
    store.post(
      `${ticket.issue}:approved:${version}`,
      ticket.issue,
      `The project owner approved Plan v${version}.`,
    );
    store.move(ticket, "tests");
    log.say(ticket.issue, `plan v${version} is approved`);
    return `Plan v${version} is approved`;
  }
}
