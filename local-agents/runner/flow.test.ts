// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { textOf } from "./context.ts";
import {
  goodTicket,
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

describe("a ticket from ready to merged", () => {
  it("plans, writes failing tests, builds, checks, passes review and merges", async () => {
    w.addIssue(7);
    w.turns({ answer: plan() }, writesTests, writesCode());
    await w.run();

    expect(step()).toBe("merged");
    expect(w.checkRuns).toEqual(["unit", "lint,typecheck,build,unit,e2e"]);
    expect(w.gh().prs).toMatchObject([
      {
        head: "feature/7-add-sum-helper",
        draft: false,
        merged: true,
        title: "feat: add sum",
      },
    ]);
    expect(w.gh().prs[0]?.body).toContain("Closes #7");
    expect(await w.remote("feature/7-add-sum-helper")).toBe(
      w.store.ticket(7)?.data.head,
    );
    expect(w.posts(7)[0]).toMatch(
      /^# Plan v1[\s\S]*## 1\. In short[\s\S]*## 9\. Not included/,
    );
    // A comment is posted at the start of a round, so the last one goes out in the next.
    await w.run();
    expect(w.posts(7).some((p) => p.includes("Draft PR: https://"))).toBe(true);
    expect(w.posts(7).at(-1)).toContain("Merged");
  });
});

describe("the queue", () => {
  it("handles the same ready label once", async () => {
    w.addIssue(7);
    w.turns({ answer: questions("Who can see it?") });
    await w.run();
    await w.run();
    w.restart();
    await w.run();
    expect(w.calls()).toHaveLength(1);
    expect(w.posts(7)).toHaveLength(1);
  });

  it.each(["someone-else", "helper[bot]"])(
    "ignores a ready label added by %s",
    async (by) => {
      w.addIssue(7, { by });
      await w.run();
      expect(w.store.tickets()).toEqual([]);
      expect(w.calls()).toEqual([]);
    },
  );

  it("starts with the oldest ready ticket, and takes the next while the first waits", async () => {
    w.addIssue(8, { at: "2026-12-23T11:00:00Z" });
    w.addIssue(7, { at: "2026-12-23T09:00:00Z" });
    w.turns(
      { answer: questions("Who can see it?") },
      { answer: plan() },
      writesTests,
      writesCode(8),
    );
    await w.run();
    expect(w.calls()[0]?.prompt).toContain("(<issue>): 7");
    expect(step(7)).toBe("answers");
    expect(step(8)).toBe("merged");
  });

  it("finishes the ticket in progress before going back to one that was answered", async () => {
    w.addIssue(7);
    w.addIssue(8);
    w.turns(
      { answer: questions("Who can see it?") },
      { answer: plan() },
      writesTests,
    );
    await w.run();
    // Ticket 8 is in the middle of its build when the answer for 7 comes in.
    w.store.setMeta("current", "8");
    w.store.move(w.store.ticket(8)!, "build");
    w.command("answer", 7, { text: "OK to all" });
    w.worker.handleEvents();
    expect(step(7)).toBe("architect");
    expect(w.worker.pick()?.issue).toBe(8);
  });

  it("keeps comments for later while GitHub can't be reached", async () => {
    w.addIssue(7);
    w.turns({ answer: questions("Who can see it?") });
    await w.run();
    w.command("answer", 7, { text: "1: everyone" });
    w.changeGh((s) => (s.down = true));
    await w.worker.tick();
    expect(w.store.unsent()).toHaveLength(1);
    w.changeGh((s) => (s.down = false));
    await w.worker.sendPosts();
    expect(w.store.unsent()).toHaveLength(0);
    expect(w.posts(7).at(-1)).toContain("Answer: everyone");
  });
});

describe("the Claude plan limit", () => {
  it("pauses until the reset, also after a restart, then goes on", async () => {
    w.addIssue(7);
    const reset = Math.floor(Date.now() / 1000) + 7200;
    w.turns({ limit: reset }, { answer: plan() }, writesTests, writesCode());
    await w.run();
    expect(step()).toBe("architect");
    expect(w.store.timer("limit")?.due).toBe(reset * 1000 + 60_000);

    w.restart();
    await w.run();
    expect(w.calls()).toHaveLength(1);

    w.clock = reset * 1000 + 61_000;
    await w.run();
    expect(step()).toBe("merged");
  });

  it("stops when Claude says paid credits are on, keeping the finished answer", async () => {
    w.addIssue(7);
    w.turns({ answer: plan(), credits: true });
    await w.run();
    expect(w.store.latestPlan(7)?.version).toBe(1);
    expect(w.store.meta("paused")).toContain("usage credits");
    expect(w.calls()).toHaveLength(1);
  });
});

describe("ready added again", () => {
  const addReady = (by?: string) =>
    w.changeGh((s) => w.label(s, 7, "ready", by));
  const newBody = "- [ ] AC-1 Something else";
  const newText = textOf({ title: "Add a sum helper", body: newBody });

  /** The developer agent can't write the tests, twice, so the ticket waits. */
  async function stopAtTests() {
    w.addIssue(7);
    const stuck = {
      answer: {
        status: "blocked",
        blocked_reason: "The page doesn't exist",
        tests: [],
        by_screenshot: [],
        summary: "Stuck",
      },
    };
    w.turns({ answer: plan() }, stuck, { answer: plan() }, stuck);
    await w.run();
    expect(step()).toBe("needs_owner");
    expect(w.store.ticket(7)?.data.retryStep).toBe("tests");
  }

  it("tries a stopped ticket again from the step where it stopped", async () => {
    await stopAtTests();
    w.turns(writesTests, writesCode());
    addReady();
    await w.run();

    expect(step()).toBe("merged");
    expect(w.callsOf("architect")).toHaveLength(2);
  });

  it("asks to accept a changed text before it tries again", async () => {
    await stopAtTests();
    const before = w.allCalls().length;
    w.changeGh((s) => (s.issues[0]!.body = newBody));
    addReady();
    await w.run();

    expect(step()).toBe("needs_owner");
    expect(w.store.ticket(7)?.data.textToAccept).toBe(newText);
    expect(w.store.ticket(7)?.data.retryStep).toBe("tests");
    expect(w.allCalls()).toHaveLength(before);

    w.turns(writesTests, writesCode());
    w.command("accept", 7, { text: newText });
    await w.run();
    expect(step()).toBe("merged");
  });

  it("asks to accept a changed text before it merges", async () => {
    goodTicket(w);
    w.changeGh((s) => (s.ci = "failed"));
    await w.run();
    expect(step()).toBe("needs_owner");
    expect(w.store.ticket(7)?.data.retryStep).toBe("github_checks");

    w.changeGh((s) => {
      s.ci = "pass";
      s.issues[0]!.body = newBody;
    });
    addReady();
    await w.run();

    expect(step()).toBe("needs_owner");
    expect(w.store.ticket(7)?.data.textToAccept).toBe(newText);
    expect(w.gh().merges).toEqual([]);

    w.command("accept", 7, { text: newText });
    await w.run();
    expect(step()).toBe("merged");
  });

  it("leaves a ticket alone that is worked on or waits for an answer or an approval", async () => {
    w.addIssue(7);
    w.turns({ answer: questions("Who can see it?") });
    await w.run();
    expect(step()).toBe("answers");

    for (const waiting of [
      "answers",
      "build",
      "github_checks",
      "design_approval",
      "approval",
      "merge_approval",
    ] as const) {
      w.store.move(w.store.ticket(7)!, waiting, { note: "As it was" });
      const before = w.store.ticket(7);
      addReady();
      await w.worker.poll();
      w.worker.handleEvents();

      expect(w.store.ticket(7), waiting).toEqual(before);
      expect(w.store.openQuestions(7), waiting).toHaveLength(1);
      expect(
        w.store.eventResult(`ready:7:${String(w.gh().events.at(-1)?.id)}`),
        waiting,
      ).toBe("already known");
    }
  });

  it("ignores ready added again by someone else on a stopped ticket", async () => {
    await stopAtTests();
    const before = w.store.ticket(7);
    const calls = w.allCalls().length;
    addReady("someone-else");
    await w.run();

    expect(w.store.ticket(7)).toEqual(before);
    expect(w.allCalls()).toHaveLength(calls);
  });

  it("is explained in the workflow page", () => {
    const page = readFileSync(
      path.resolve(import.meta.dirname, "../../docs/workflow/local-agents.md"),
      "utf8",
    );
    const section = page
      .split("### When it stops")[1]
      ?.split("### Where things are")[0];
    expect(section).toContain("Adding `ready` again");
  });
});

describe("commands", () => {
  it("pause and resume", async () => {
    w.command("pause", null);
    w.addIssue(7);
    w.turns({ answer: questions("Who?") });
    await w.run();
    expect(w.calls()).toEqual([]);
    w.command("resume", null);
    await w.run();
    expect(step()).toBe("answers");
  });

  it("stop ends a ticket until ready is added again", async () => {
    w.addIssue(7);
    w.turns({ answer: questions("Who?") });
    await w.run();
    w.command("stop", 7);
    await w.run();
    expect(step()).toBe("stopped");
    w.changeGh((s) => w.label(s, 7, "ready"));
    w.turns({ answer: questions("Who, again?") });
    await w.run();
    expect(step()).toBe("answers");
    expect(w.store.openQuestions(7).map((q) => q.question)).toEqual([
      "Who, again?",
    ]);
  });
});
