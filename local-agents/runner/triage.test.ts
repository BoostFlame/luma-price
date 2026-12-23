// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { status } from "./commands.ts";
import {
  answersOnly,
  elsewhere,
  finding,
  fixes,
  goodTicket,
  World,
} from "./testing/world.ts";

vi.setConfig({ testTimeout: 180_000 });
let w: World;
beforeEach(() => {
  w = new World();
});
afterEach(() => w.remove());
const ticket = () => w.store.ticket(7)!;
const step = () => ticket()?.step;

const decision = (change: Record<string, unknown>) => ({
  answer: {
    decisions: [
      {
        finding_ids: ["T1"],
        answer: "new_ticket",
        reason: "Real",
        thread_reply: "Tracked in ticket {ticket}, not fixed here.",
        urgent: false,
        urgent_reason: null,
        duplicate_of: null,
        ticket: null,
        ...change,
      },
    ],
    summary: "Sorted.",
  },
});
const newTicket = {
  title: "Make the home page faster",
  type: "bug",
  risk: "medium",
  risk_reason: "Speed",
  spec: "spec:001",
  design: false,
  body: "Spec: none\n\n## What\nFaster.",
};
const report = (change: Record<string, unknown> = {}) =>
  w.round(1, "code-review", {
    answer: { maybe_elsewhere: [elsewhere(change)] },
  });

it("isn't used when nothing may belong elsewhere", async () => {
  goodTicket(w);
  w.round(1, "code-review", {
    answer: { verdict: "changes", findings: [finding()] },
  });
  w.round(2, "fix", fixes(2));
  await w.run();
  expect(w.callsOf("product-owner")).toEqual([]);
});

it("creates one Backlog ticket, never ready, and says so in the thread", async () => {
  goodTicket(w);
  report();
  w.round(1, "product-owner", decision({ ticket: newTicket }));
  await w.run();
  const made = w.gh().issues.filter((i) => i.number >= 200);
  expect(made).toHaveLength(1);
  expect(made[0]?.labels.map((l) => l.name).sort()).toEqual([
    "bug",
    "risk:medium",
    "spec:001",
  ]);
  expect(made[0]?.body).toContain("## What");
  expect(w.threads()[0]?.replies[0]).toContain(
    `Tracked in ticket #${made[0]?.number}, not fixed here.`,
  );
  expect(w.threads()[0]?.resolved).toBe(true);
  expect(w.store.threads(7)[0]?.tracked_in).toBe(made[0]?.number);
  expect(w.callsOf("fix")).toEqual([]);
  expect(step()).toBe("merged");
});

it("links a duplicate instead of creating a ticket", async () => {
  w.changeGh((s) =>
    s.issues.push({
      number: 38,
      user: { login: "BoostFlame", type: "User" },
      title: "Slow home page",
      body: "",
      state: "open",
      labels: [],
    }),
  );
  goodTicket(w);
  report();
  w.round(
    1,
    "product-owner",
    decision({
      answer: "duplicate",
      duplicate_of: 38,
      thread_reply: "Tracked in ticket 38, not fixed here.",
    }),
  );
  await w.run();
  await w.run();
  expect(w.gh().issues.filter((i) => i.number >= 200)).toEqual([]);
  expect(w.threads()[0]?.replies[0]).toContain("#38");
  expect(w.posts(38)[0]).toContain("https://github.example/pull/101");
});

it("refuses a duplicate of a ticket that doesn't exist", async () => {
  goodTicket(w);
  report();
  w.round(
    1,
    "product-owner",
    decision({ answer: "duplicate", duplicate_of: 999 }),
  );
  await w.run();
  expect(w.callsOf("product-owner")).toHaveLength(3);
  expect(step()).toBe("needs_owner");
});

it("sends a finding that belongs here after all to the developer agent", async () => {
  goodTicket(w);
  report();
  w.round(
    1,
    "product-owner",
    decision({ answer: "belongs_here", thread_reply: "It breaks AC-1." }),
  );
  w.round(2, "fix", fixes(2));
  await w.run();
  expect(w.callsOf("fix")).toHaveLength(1);
  expect(step()).toBe("merged");
});

it("settles 'not part of this ticket' replies", async () => {
  goodTicket(w);
  w.round(1, "code-review", {
    answer: { verdict: "changes", findings: [finding()] },
  });
  w.round(
    2,
    "fix",
    answersOnly({
      answer: "not_this_ticket",
      reply: "It was there before.",
      evidence: "git blame",
    }),
  );
  w.round(2, "product-owner", decision({ ticket: newTicket }));
  await w.run();
  const [thread] = w.threads();
  expect(thread?.replies).toHaveLength(2);
  expect(thread?.replies[0]).toContain("It was there before.");
  expect(thread?.resolved).toBe(true);
  // The reviewer isn't asked to check it: the product owner agent settled it.
  expect(w.callsOf("code-review")).toHaveLength(2);
  expect(step()).toBe("merged");
});

it("lets the product owner agent mark one as urgent, which then gets no public ticket", async () => {
  goodTicket(w);
  report();
  w.round(
    1,
    "product-owner",
    decision({ ticket: newTicket, urgent: true, urgent_reason: "Data loss" }),
  );
  await w.run();
  expect(status(w.store, true)).toContain("Data loss");
  expect(w.gh().issues.filter((i) => i.number >= 200)).toEqual([]);
  expect(w.threads()[0]?.replies[0]).toContain(
    "The project owner looks at it first",
  );
  expect(w.threads()[0]?.resolved).toBe(true);
  expect(w.posts(7).join()).not.toContain("Data loss");
  expect(step()).toBe("merge_approval");
});

it("wants an answer for each finding exactly once", async () => {
  goodTicket(w);
  report();
  w.round(
    1,
    "product-owner",
    decision({ finding_ids: ["T1", "T5"], answer: "not_a_problem" }),
  );
  await w.run();
  expect(w.callsOf("product-owner")).toHaveLength(3);
  expect(step()).toBe("needs_owner");
});
