// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type BacklogTicket,
  backlog,
  dependencies,
  needsDesign,
  whyNot,
} from "./backlog.ts";
import { designs, plan, World } from "./testing/world.ts";

vi.setConfig({ testTimeout: 60_000 });

describe("what a ticket says it depends on", () => {
  it.each([
    ["Depends on #14. Uses a key from #15.", [14]],
    [
      "- Depends on #114 (sign-in) and #18 (app shell, with a menu).",
      [114, 18],
    ],
    ["**Blocked by:** #7, #8", [7, 8]],
    ["depends on #16 being merged; it also edits this. Related: #20", [16]],
    ["Depends on other/repo#3\nSee #4", []],
    ["Nothing here, but see #9", []],
  ])("reads %s", (text, numbers) => {
    expect(dependencies(text)).toEqual(numbers);
  });
});

describe("why a ticket can't start", () => {
  const ticket = (change: Partial<BacklogTicket> = {}): BacklogTicket => ({
    number: 7,
    title: "Add a sum helper",
    labels: ["feature"],
    byOwner: true,
    ready: null,
    waitsFor: [],
    blockedBy: 0,
    ...change,
  });
  it.each<[string, Partial<BacklogTicket>, string]>([
    ["another ticket", { waitsFor: [5, 6] }, "waits for #5 and #6"],
    ["GitHub's own list", { blockedBy: 1 }, "GitHub lists"],
    ["someone else's label", { ready: "other" }, "someone else"],
    ["its own label", { ready: "owner" }, "already marked ready"],
  ])("because of %s", (_, change, why) => {
    expect(whyNot(ticket(change))).toContain(why);
  });
  it("but not because it still needs a design", () => {
    const design = ticket({ labels: ["design"] });
    expect(needsDesign(design)).toBe(true);
    expect(whyNot(design)).toBeNull();
    expect(whyNot(ticket())).toBeNull();
  });
});

describe("choosing tickets", () => {
  let w: World;
  beforeEach(() => {
    w = new World();
  });
  afterEach(() => w.remove());
  const listed = () => backlog(w.store)?.tickets.map((t) => t.number);
  const labelled = () => w.gh().events.map((e) => e.issue);
  /** Chooses tickets and returns the runner's answer. */
  const choose = async (...issues: number[]) => {
    const key = w.command("queue", null, { issues });
    await w.run();
    return w.store.eventResult(key);
  };

  it("lists open tickets that haven't started, and starts none by itself", async () => {
    w.addIssue(9, { ready: false });
    w.addIssue(8, { ready: false, body: "Depends on #9 and #3." });
    w.addIssue(7);
    w.turns({ answer: plan() });
    await w.run();
    expect(listed()).toEqual([8, 9]);
    expect(backlog(w.store)?.tickets[0]?.waitsFor).toEqual([9]);
    expect(labelled()).toEqual([7]);
  });

  it("marks the chosen ones ready on GitHub, and takes them from there", async () => {
    w.addIssue(8, { ready: false, labels: ["feature", "risk:high"] });
    w.addIssue(7, { ready: false, labels: ["feature", "risk:high"] });
    w.addIssue(9, { ready: false });
    w.turns({ answer: plan() }, { answer: plan() });
    await w.run();
    expect(await choose(8, 7)).toContain("Added to the queue: ticket 7, 8");
    // `run` ends when nothing is left to do, and the label goes out in the next round.
    await w.run();
    expect(labelled()).toEqual([7, 8]);
    expect(w.store.tickets().map((t) => [t.issue, t.step])).toEqual([
      [7, "approval"],
      [8, "approval"],
    ]);
    expect(listed()).toEqual([9]);
  });

  it("starts a ticket that needs a design with the designer", async () => {
    w.addIssue(7, { ready: false, labels: ["design", "feature"] });
    await w.run();
    w.round(1, "designer", designs());
    await choose(7);
    await w.run();
    expect(w.store.ticket(7)?.step).toBe("design_approval");
  });

  it("refuses what is blocked, taken, closed or not a ticket", async () => {
    w.addIssue(7);
    w.addIssue(8, { ready: false, body: "Depends on #9." });
    w.addIssue(9, { ready: false });
    w.turns({ answer: plan({ risk: { level: "high", reason: "x" } }) });
    await w.run();
    const said = await choose(7, 8, 99);
    await w.run();
    expect(said).toContain("Ticket 7 wasn't added: the runner already has it");
    expect(said).toContain("Ticket 8 wasn't added: it waits for #9");
    expect(said).toContain("Ticket 99 wasn't added: it isn't an open ticket");
    expect(labelled()).toEqual([7]);
  });

  it("doesn't mark a ticket that was closed meanwhile", async () => {
    w.addIssue(7, { ready: false });
    await w.run();
    await choose(7);
    w.changeGh((s) => (s.issues[0]!.state = "closed"));
    await w.run();
    expect(labelled()).toEqual([]);
    expect(w.store.unsent()).toEqual([]);
  });

  it("still asks before agents read a text someone else wrote", async () => {
    w.addIssue(7, { ready: false, author: "stranger" });
    await w.run();
    await choose(7);
    await w.run();
    expect(w.store.ticket(7)?.step).toBe("needs_owner");
    expect(w.store.ticket(7)?.data.textToAccept).toBeTruthy();
    expect(w.calls()).toEqual([]);
  });
});
