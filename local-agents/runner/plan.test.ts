// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { status } from "./commands.ts";
import {
  plan,
  questions,
  writesCode,
  writesTests,
  World,
} from "./testing/world.ts";

vi.setConfig({ testTimeout: 180_000 });
let w: World;
beforeEach(() => {
  w = new World();
});
afterEach(() => w.remove());
const step = (issue = 7) => w.store.ticket(issue)?.step;

describe("questions", () => {
  beforeEach(async () => {
    w.addIssue(7);
    w.turns({ answer: questions("Who can see it?", "What color?") });
    await w.run();
  });

  it("writes no plan until every question has an answer", async () => {
    w.say(7, "1: only Admins");
    await w.run();
    expect(step()).toBe("answers");
    expect(w.calls()).toHaveLength(1);
    expect(status(w.store, true)).toContain("2. What color?");

    w.turns({ answer: plan() }, writesTests, writesCode());
    w.say(7, "2: green");
    await w.run();
    expect(step()).toBe("merged");
    expect(w.store.questions(7).map((q) => q.answer)).toEqual([
      "only Admins",
      "green",
    ]);
  });

  it("doesn't take an answer from anyone else, or from its own comments", async () => {
    w.say(7, "OK to all", "someone-else");
    await w.run();
    w.restart();
    await w.run();
    expect(step()).toBe("answers");
    expect(w.store.openQuestions(7)).toHaveLength(2);
  });

  it("refuses a plan that comes together with questions", async () => {
    w.command("answer", 7, { text: "ok to all" });
    w.turns(
      { answer: { ...questions("One more?"), plan: plan().plan } },
      { answer: questions("One more?") },
    );
    await w.run();
    expect(w.store.latestPlan(7)).toBeNull();
    expect(w.calls()[2]?.prompt).toContain(
      "can't be a plan while questions are open",
    );
  });
});

describe("a high-risk plan", () => {
  beforeEach(async () => {
    w.addIssue(7, { labels: ["feature", "risk:high"] });
    // The architect says low. The ticket's own risk wins.
    w.turns({ answer: plan({}, "low") });
    await w.run();
  });

  it("waits, and its risk can't be lowered by the architect", async () => {
    expect(step()).toBe("approval");
    expect(w.calls()).toHaveLength(1);
    await w.run();
    expect(w.posts(7)[0]).toMatch(
      /High: The ticket is marked high[\s\S]*Approval needed: yes/,
    );
  });

  it("refuses the approval of an older version", async () => {
    w.command("changes", 7, { text: "Use green" });
    const next = plan({}, "high");
    next.version_note = {
      what_changed: "Green",
      why: "Asked",
      asked_by: "the project owner",
    };
    w.turns({ answer: next });
    await w.run();
    expect(w.calls()[1]?.prompt).toContain("Use green");

    const old = w.command("approve", 7, { version: 1 });
    await w.run();
    expect(w.store.eventResult(old)).toContain("Not approved");
    expect(step()).toBe("approval");
    expect(w.calls()).toHaveLength(2);

    w.turns(writesTests, writesCode());
    w.command("approve", 7, { version: 2 });
    await w.run();
    expect(step()).toBe("merge_approval");
    await w.run();
    const plans = w.posts(7).filter((p) => p.startsWith("# Plan"));
    expect(plans.map((p) => p.split("\n")[0])).toEqual([
      "# Plan v1",
      "# Plan v2",
    ]);
  });

  it("never builds without an approval, whatever step the ticket is on", async () => {
    w.store.move(w.store.ticket(7)!, "tests");
    await expect(w.run()).rejects.toThrow("isn't approved");
    expect(w.calls()).toHaveLength(1);
  });
});
