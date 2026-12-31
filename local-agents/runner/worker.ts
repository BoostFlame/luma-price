import {
  backlog,
  type BacklogTicket,
  numbersOf,
  saveBacklog,
  toBacklogTicket,
  whyNot,
} from "./backlog.ts";
import { POLL_MS, TROUBLE_MS, UNKNOWN_LIMIT_MS } from "./config.ts";
import { ToolError } from "./exec.ts";
import { type Comment, marker, MARKER } from "./github.ts";
import { clean, readAnswers } from "./render.ts";
import { Refused } from "./repo.ts";
import { type Context, isDesign, Paused, TextChanged } from "./agents.ts";
import { textOf } from "./context.ts";
import { Steps } from "./steps.ts";
import {
  type InboxEvent,
  type OutboxRow,
  type Ticket,
  WORKING,
} from "./store.ts";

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
        store.setMeta("github_problem", null);
        store.setTimer("poll", store.now() + POLL_MS, "look at GitHub");
      }
    } catch (error) {
      if (!(error instanceof ToolError)) throw error;
      // What wasn't sent stays in the outbox. The commands on the Mac still work without GitHub.
      store.setTimer("poll", store.now() + POLL_MS, "look at GitHub");
      const problem = `GitHub can't be reached, trying again soon: ${clean(error.message, this.c.secrets).split("\n")[0]}`;
      store.setMeta("github_problem", problem);
      log.say(null, problem);
    }
    this.handleEvents();
    if (
      store.meta("paused") ||
      this.waiting("limit") ||
      this.waiting("trouble") ||
      this.waiting("checks")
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
      if (error instanceof TextChanged) {
        const why = error.byOwner
          ? "The text of this ticket changed after it was marked `ready`."
          : "Someone other than the project owner wrote this ticket, so agents don't read it yet.";
        return this.steps.askOwner(
          ticket,
          `${why} Read it as it is now. If agents may work from exactly this text, run \`luma accept ${ticket.issue} ${error.text}\` on the MacBook.`,
          {
            textToAccept: error.text,
            textToRead: { title: error.issue.title, body: error.issue.body },
          },
        );
      }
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
    const { store } = this.c;
    for (const row of store.unsent()) {
      if (await this.send(row)) this.c.at?.("posted");
      store.markSent(row.key);
    }
  }
  /** Returns false when GitHub already has it. */
  private async send(row: OutboxRow): Promise<boolean> {
    const { github, store } = this.c;
    const { issue: number, kind, extra } = row;
    if (kind === "ready") {
      const { state, labels } = await github.issue(number);
      if (state !== "open" || labels.includes("ready")) return false;
      // The project owner chose it, so the label counts as theirs.
      await github.addLabel(number, "ready");
      // Looks at GitHub right away, so the ticket doesn't wait for the next minute.
      store.clearTimer("poll");
      return true;
    }
    if (kind === "label") {
      await github.addLabel(number, extra.label ?? "");
      return true;
    }
    // Cleaned again here, so nothing gets out without it.
    const body = `${clean(row.body, this.c.secrets)}\n\n${marker(row.key)}`;
    if (kind === "comment") {
      if ((await github.comments(number)).some((c) => ownKey(c) === row.key))
        return false;
      await github.comment(number, body);
      return true;
    }
    const threads = await github.threads(number);
    if (kind === "thread") {
      if (threads.some((t) => t.key === row.key)) return false;
      await github.startThread(
        number,
        body,
        extra.commit ?? "",
        extra.path ?? "",
        extra.line ?? null,
      );
      return true;
    }
    const thread = threads.find((t) => t.key === extra.thread);
    // Someone deleted the thread. The runner's own copy still has it.
    if (!thread) return false;
    if (kind === "reply") {
      if ((await github.threadCommentKeys(number)).has(row.key)) return false;
      await github.reply(number, thread.commentId, body);
      return true;
    }
    const resolved = kind === "resolve";
    if (thread.resolved === resolved) return false;
    await github.setResolved(thread.id, resolved);
    return true;
  }

  /** Turns what's new on GitHub into events. */
  async poll(): Promise<void> {
    const { store, github, log } = this.c;
    const { issues, open } = await github.openIssues();
    const seen: BacklogTicket[] = [];
    for (const issue of issues) {
      const ready = issue.labels.includes("ready");
      const added = ready
        ? await github.labelAdded(issue.number, "ready")
        : null;
      const by = added && !added.byOwner ? "other" : "owner";
      seen.push(toBacklogTicket(issue, open, ready ? by : null));
      if (!added) continue;
      if (added.byOwner)
        store.addEvent(
          `ready:${issue.number}:${added.id}`,
          "ready",
          issue.number,
          {
            title: issue.title,
            labels: issue.labels,
            at: added.at,
            // Only the project owner's own text counts as read by them.
            text: issue.byOwner ? textOf(issue) : null,
          },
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
    saveBacklog(store, seen);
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
    if (event.type === "queue")
      return this.queue(numbersOf(event.payload.issues), event.id);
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
      else if (ticket.step === "needs_owner") {
        // Returns before the text is saved: a new label doesn't accept a changed text.
        store.move(ticket, ticket.data.retryStep ?? "architect", {
          data: { readText: true },
        });
        log.say(
          event.issue,
          "was marked ready again, so it is tried again from where it stopped",
        );
        return "Trying again";
      } else return "already known";
      store.setMeta(`text:${event.issue}`, text || null);
      log.say(event.issue, `is ready: ${title}`);
      return "added";
    }
    if (!ticket) return `Ticket ${event.issue} isn't in the runner`;
    // The dashboard says which state of the ticket was on the page that was used.
    if (
      typeof event.payload.seq === "number" &&
      event.payload.seq !== ticket.seq
    )
      return `Nothing was done: ticket ${ticket.issue} has changed since you opened this page. Look at it again first`;
    if (event.type === "answer")
      return this.answer(
        ticket,
        text,
        event.payload.onTicket === true,
        event.id,
      );
    if (event.type === "approve")
      return this.approve(ticket, Number(event.payload.version));
    if (event.type === "approve-design")
      return this.approveDesign(ticket, Number(event.payload.version));
    if (event.type === "changes") {
      if (
        ticket.step === "design_approval" ||
        (ticket.step === "needs_owner" && isDesign(ticket.data.retryStep))
      )
        return this.changeDesign(ticket, text, event.id);
      if (!["approval", "merge_approval", "needs_owner"].includes(ticket.step))
        return `Ticket ${ticket.issue} isn't waiting for you, so nothing can change now. Stop it first`;
      if (ticket.data.pushed) return this.changePr(ticket, text, event.id);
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
    if (event.type === "merge") {
      const commit =
        typeof event.payload.commit === "string" ? event.payload.commit : "";
      return this.steps.approveMerge(ticket, commit);
    }
    if (event.type === "accept") {
      const { textToAccept } = ticket.data;
      if (ticket.step !== "needs_owner" || !textToAccept)
        return `Ticket ${ticket.issue} has no text waiting to be accepted`;
      if (text !== textToAccept)
        return `Not accepted: the code is ${textToAccept}. Read the ticket again first`;
      store.setMeta(`text:${ticket.issue}`, textToAccept);
      store.move(ticket, ticket.data.retryStep ?? "architect", {
        data: { textToAccept: undefined, textToRead: undefined },
      });
      return "Accepted. Agents work from exactly this text";
    }
    if (event.type === "seen") {
      const { ids } = event.payload;
      const count = store.markSeen(
        ticket.issue,
        Array.isArray(ids) ? ids.map(String) : undefined,
      );
      return count
        ? `${count} urgent finding(s) marked as seen`
        : `Ticket ${ticket.issue} has no urgent findings`;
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

  /**
   * Marks the chosen tickets ready on GitHub, one after the other. They come back from there
   * like any ticket the project owner marks, so the same rules decide what is taken.
   */
  private queue(numbers: number[], eventId: number): string {
    const { store } = this.c;
    const tickets = backlog(store)?.tickets ?? [];
    const added: number[] = [];
    const refused: string[] = [];
    for (const number of numbers) {
      const ticket = tickets.find((t) => t.number === number);
      const why = store.ticket(number)
        ? "the runner already has it"
        : ticket
          ? whyNot(ticket)
          : "it isn't an open ticket";
      if (why) {
        refused.push(`Ticket ${number} wasn't added: ${why}.`);
        continue;
      }
      store.post(`${number}:ready:${eventId}`, number, "", "ready");
      added.push(number);
    }
    const said = added.length
      ? [
          `Added to the queue: ticket ${added.join(", ")}. The runner marks ${added.length === 1 ? "it" : "them"} ready on GitHub first.`,
        ]
      : [];
    return [...said, ...refused].join(" ");
  }

  /** A change to a PR that is already open: the developer agent does it and everyone looks again. */
  private changePr(ticket: Ticket, text: string, eventId: number): string {
    const { store } = this.c;
    const { round = 1, limit = round, pushed } = ticket.data;
    store.post(
      `${ticket.issue}:changes:${eventId}`,
      ticket.issue,
      clean(`The project owner asked for a change to the PR:\n\n${text}`),
    );
    store.move(ticket, "fix", {
      data: {
        request: text,
        limit: Math.max(limit, round + 1),
        start: pushed,
        keep: true,
      },
    });
    return "The developer agent will change the PR, and the reviewers look at it again";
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

  /** Only a command of the project owner gets here. An agent's answer never does. */
  private approveDesign(ticket: Ticket, version: number): string {
    const { store, log } = this.c;
    const latest = store.latestDesign(ticket.issue);
    if (ticket.step !== "design_approval" || !latest)
      return `Ticket ${ticket.issue} has no design waiting for approval`;
    if (version !== latest.version)
      return `Not approved: v${version} isn't the newest design. Look at v${latest.version}, then approve that one`;
    store.post(
      `${ticket.issue}:design-approved:${version}`,
      ticket.issue,
      `The project owner approved Design v${version} (commit ${latest.commit}). The architect plans from it.`,
    );
    // So the ticket goes straight on when it is ever started again.
    store.post(
      `${ticket.issue}:design-label:${version}`,
      ticket.issue,
      "",
      "label",
      { label: "design:approved" },
    );
    store.move(ticket, "architect", { data: { designApproved: true } });
    log.say(ticket.issue, `design v${version} is approved`);
    return `Design v${version} is approved. The architect goes on`;
  }
  private changeDesign(ticket: Ticket, text: string, eventId: number): string {
    const { store } = this.c;
    store.post(
      `${ticket.issue}:changes:${eventId}`,
      ticket.issue,
      clean(`The project owner asked for a change to the design:\n\n${text}`),
    );
    // A request that no version answers yet still counts.
    const { designRequest } = ticket.data;
    store.move(ticket, "design", {
      data: {
        designRequest: designRequest ? `${designRequest}\n\n${text}` : text,
      },
    });
    return "The designer will make a new version";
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
