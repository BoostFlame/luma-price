// @vitest-environment node
// The dashboard on top of the real worker, with the same made-up Claude and GitHub as the runner's own tests.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { textOf } from "../context.ts";
import {
  designs,
  goodTicket,
  plan,
  questions,
  World,
} from "../testing/world.ts";
import { Desk } from "./testing.ts";

vi.setConfig({ testTimeout: 60_000 });
let w: World;
let d: Desk;
beforeEach(async () => {
  w = new World();
  d = new Desk(w);
  await d.start();
  await d.enter();
});
afterEach(async () => {
  await d.remove();
  w.remove();
});
const ticket = () => w.store.ticket(7)!;
/** What the page says after an action was handled. */
const said = async (answer: { headers: Record<string, unknown> }) => {
  await w.run();
  return d.page(String(answer.headers.location));
};

it("answers the architect's questions, one by one or all as recommended", async () => {
  w.addIssue(7);
  w.turns({ answer: questions("Who sees it?", "How long?") });
  await w.run();
  expect(await d.page()).toContain("Who sees it?");
  await d.press("/", "answer", { "pick-1": "No", "own-2": "Until\n1: Friday" });
  w.turns({ answer: plan() });
  await w.run();
  expect(w.store.questions(7).map((q) => q.answer)).toEqual([
    "No",
    "Until 1: Friday",
  ]);
});
it("takes every recommendation with one button", async () => {
  w.addIssue(7);
  w.turns({ answer: questions("Who sees it?", "How long?") });
  await w.run();
  await d.press("/", "answer", { all: "1", "pick-1": "No" });
  w.turns({ answer: plan() });
  await w.run();
  expect(w.store.questions(7).map((q) => q.answer)).toEqual(["Yes", "Yes"]);
});

it("approves exactly the plan version on the page", async () => {
  w.addIssue(7, { labels: ["feature", "risk:high"] });
  w.turns({ answer: plan() });
  await w.run();
  const page = await d.page();
  expect(page).toContain("Approve Plan v1");
  // A new version arrives while the page is open.
  const hidden = Object.fromEntries(
    [
      ...(
        /<form[^>]*>(?:(?!<\/form>)[\s\S])*value="approve"[\s\S]*?<\/form>/.exec(
          page,
        )?.[0] ?? ""
      ).matchAll(/name="([^"]+)" value="([^"]*)"/g),
    ].map((m) => [m[1]!, m[2]!]),
  );
  w.turns({ answer: plan({ in_short: "Another plan." }) });
  await d.press("/ticket/7", "changes", { text: "Use green" });
  await w.run();
  expect(w.store.latestPlan(7)?.version).toBe(2);
  const old = await d.ask("/do", { method: "POST", form: hidden });
  expect(await said(old)).toContain("has changed since you opened this page");
  expect(ticket().step).toBe("approval");
  expect(w.store.isApproved(7, 1)).toBe(false);

  const both = await d.page("/ticket/7");
  expect(both).toContain("Plan v2");
  expect(both).toContain("Plan v1");
  expect(both).toContain("Another plan.");
  expect(w.posts(7).join()).toContain("Use green");
  await d.press("/ticket/7", "approve");
  await w.run();
  expect(w.store.isApproved(7, 2)).toBe(true);
});

it("merges exactly the commit on the page, and an old page can't", async () => {
  goodTicket(w, { labels: ["feature", "risk:low", "needs-human-review"] });
  await w.run();
  const old = ticket();
  const token = /name="token" value="([^"]+)"/.exec(await d.page())![1]!;
  const send = (seq: number, commit: string) =>
    d.ask("/do", {
      method: "POST",
      form: { type: "merge", issue: "7", seq: String(seq), commit, token },
    });
  w.pushTo("master", { "other.txt": "x\n" });
  await d.press("/", "merge");
  await w.run();
  // Master was added, so there is a new commit to approve.
  expect(ticket().step).toBe("merge_approval");
  expect(await said(await send(old.seq, old.data.head!))).toContain(
    "has changed since",
  );
  expect(await said(await send(ticket().seq, old.data.head!))).toContain(
    "Not approved",
  );
  expect(w.gh().merges).toEqual([]);
  const now = ticket().data.head;
  await d.press("/ticket/7", "merge");
  await w.run();
  expect(w.gh().merges).toEqual([{ number: 101, sha: now }]);
  // It looked twice. What Claude had already read isn't counted: the stand-in reports 5 million of it.
  expect(w.store.usage(7).find((u) => u.agent === "merge")).toMatchObject({
    tokens: 2000,
    ms: 120_000,
  });
  const done = await d.page();
  expect(done).toContain("2 rounds");
});

it("lets the project owner read and accept the exact text of a ticket", async () => {
  w.addIssue(7, {
    author: "stranger",
    body: "- [ ] AC-1 It adds <!-- and more -->",
  });
  w.turns({ answer: plan() });
  await w.run();
  const page = await d.page();
  expect(page).toContain("It adds &lt;!-- and more --&gt;");
  await d.press("/", "accept");
  await w.run();
  expect(w.store.meta("text:7")).toBe(
    textOf({
      title: "Add a sum helper",
      body: "- [ ] AC-1 It adds <!-- and more -->",
    }),
  );
  expect(w.callsOf("architect")).toHaveLength(1);
});

it("retries, stops, pauses and resumes", async () => {
  goodTicket(w);
  w.changeGh((s) => (s.ci = "failed"));
  await w.run();
  expect(ticket().step).toBe("needs_owner");
  await d.press("/", "pause");
  await w.run();
  expect(await d.page()).toContain("Paused by the project owner");
  await d.press("/", "resume");
  await w.run();
  expect(w.store.meta("paused")).toBeNull();
  await d.press("/", "retry");
  await w.run();
  expect(ticket().step).toBe("needs_owner");
  await d.press("/ticket/7", "stop");
  await w.run();
  expect(ticket().step).toBe("stopped");
});

it("marks as seen only the private findings that were on the page", async () => {
  goodTicket(w, { labels: ["feature", "risk:low", "needs-human-review"] });
  await w.run();
  const add = (title: string) =>
    w.store.addThread(7, {
      key: title,
      round: 1,
      raised_by: "security",
      severity: "vuln",
      title,
      body: "Details",
      path: null,
      line: null,
      status: "resolved",
      private: true,
      tracked_in: null,
      needs_check: false,
      urgent: null,
      replies: [],
    });
  add("First hole");
  await d.press("/", "seen");
  add("Second hole");
  await w.run();
  const page = await d.page();
  expect(page).toContain("Second hole");
  expect(w.store.urgent().map((u) => u.thread.title)).toEqual(["Second hole"]);
});

it("puts the tickets chosen on the page in the queue", async () => {
  w.addIssue(7, { ready: false, labels: ["feature", "risk:high"] });
  w.addIssue(8, { ready: false });
  await w.run();
  const nothing = await d.press("/", "queue");
  expect(await d.page(String(nothing.headers.location))).toContain(
    "Nothing was sent",
  );
  w.turns({ answer: plan() });
  const answer = await d.press("/", "queue", { pick: "7" });
  // Until the runner is done with it, it can't be chosen twice.
  expect(await d.page()).not.toMatch(/name="pick"\s+value="7"/);
  expect(await said(answer)).toContain("Added to the queue: ticket 7");
  await w.run();
  expect(ticket().step).toBe("approval");
  expect(await d.page()).toMatch(/name="pick"\s+value="8"/);
});

it("says so when nothing was filled in", async () => {
  w.addIssue(7, { labels: ["feature", "risk:high"] });
  w.turns({ answer: plan() });
  await w.run();
  const answer = await d.press("/", "changes", { text: "  " });
  expect(await d.page(String(answer.headers.location))).toContain(
    "Nothing was sent",
  );
  expect(w.store.openEvents()).toEqual([]);
});

it("shows a design, takes a change, and approves only the version on the page", async () => {
  w.addIssue(7, { labels: ["feature", "risk:high", "design"] });
  w.round(1, "designer", designs());
  await w.run();
  const page = await d.page();
  expect(page).toContain("First design.");
  const picture = /src="(\/screen\/[^"]+)"/.exec(page)?.[1] ?? "";
  expect((await d.ask(picture)).status).toBe(200);

  w.round(2, "designer", designs("Second"));
  await d.press("/ticket/7", "changes", { text: "Use green" });
  await w.run();
  const both = await d.page("/ticket/7");
  expect(both).toContain("Second design.");
  expect(both).toContain("First design.");
  expect(both).not.toContain("QA’s screenshots");

  w.turns({ answer: plan() });
  await d.press("/", "approve-design");
  await w.run();
  expect(ticket().step).toBe("approval");
});
