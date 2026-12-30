// @vitest-environment node
import { appendFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { Desk, HEAD, mergeData } from "./testing.ts";

let d: Desk;
beforeEach(async () => {
  d = new Desk();
  await d.start();
  await d.enter();
});
afterEach(() => d.remove());
/** The page's text in reading order, without tags. */
const text = async (at = "/") =>
  (await d.page(at))
    .replace(/<head[\s\S]*?<\/head>|<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

it("puts what needs the project owner first, then the work, the queue and what is done", async () => {
  d.ticket(
    12,
    "merged",
    mergeData({ round: 2 }),
    "https://github.com/BoostFlame/luma-price/pull/90",
  );
  d.store.addUsage(12, "architect", { tokens: 41_000, ms: 6 * 60_000 });
  d.store.addUsage(12, "developer", { tokens: 80_000, ms: 20 * 60_000 });
  d.ticket(24, "build");
  d.store.setMeta("current", "24");
  d.store.startRun(d.store.ticket(24)!);
  appendFileSync(
    path.join(d.home, "logs/runner.log"),
    "2026-12-23 10:00  Ticket 24: plan v1 is on the ticket\n2026-12-23 10:01  Ticket 2: other\n",
  );
  d.ticket(26, "architect");
  d.ticket(21, "answers");
  d.questions(21);
  d.ticket(17, "merge_approval", mergeData());
  d.finding(17, {
    private: true,
    status: "resolved",
    title: "An old hole",
    severity: "vuln",
  });
  const page = await text();
  const order = [
    "An old hole",
    "Change a product's price",
    "Working now",
    "Search by category",
    "Queue",
    "Import prices from a file",
    "Done",
    "Show prices in Bs",
  ];
  const places = order.map((o) => page.replaceAll("&#39;", "'").indexOf(o));
  expect(
    places.every((p) => p >= 0),
    String(places),
  ).toBe(true);
  expect(places).toEqual([...places].sort((a, b) => a - b));
  expect(page).toContain("the developer agent writes the code");
  expect(page).toContain("plan v1 is on the ticket");
  expect(page).not.toContain("Ticket 2: other");
  expect(page).toContain("2 rounds");
  expect(page).toContain("26 min");
  expect(page).toContain("121 thousand tokens");
});

it("offers the open tickets that can start, and says why others can't", async () => {
  expect(await text()).toContain("after the runner’s next look at GitHub");
  d.ticket(26, "build");
  d.backlog(
    { number: 26 },
    { number: 31, byOwner: false },
    { number: 34, ready: "owner" },
    { number: 36, waitsFor: [34] },
  );
  const page = await d.page();
  const boxes = [...page.matchAll(/name="pick"\s+value="(\d+)"/g)];
  expect(boxes.map((m) => m[1])).toEqual(["31"]);
  const words = await text();
  expect(words).toContain("written by someone else");
  expect(words).toMatch(/On the way to the queue\s+Edit categories/);
  expect(words).toMatch(
    /Can’t start yet\s+Move products between categories.*waits for #34/,
  );
  expect(words).not.toContain("As it was on GitHub at");
});

it("shows a finding with both sides, and what stays private", async () => {
  d.ticket(17, "merge_approval", mergeData({ untested: ["AC-3: no camera"] }));
  d.finding(17, {
    replies: [
      { by: "The developer agent", round: 2, text: "It keeps the centavos." },
      { by: "Code review", round: 2, text: "Only when there is a comma." },
    ],
  });
  const page = await text("/ticket/17");
  for (const part of [
    "The price is rounded wrong",
    "src/lib/price.ts:12",
    "It keeps the centavos.",
    "Only when there is a comma.",
    "AC-3: no camera",
    HEAD,
    "Matches the plan.",
  ])
    expect(page).toContain(part);
});

it("shows waits and problems", async () => {
  d.store.setTimer("limit", Date.parse("2026-12-23T20:00:00Z"), "limit");
  d.store.setTimer("trouble", Date.now() + 60_000, "docker info failed");
  d.store.setMeta(
    "start_problem",
    JSON.stringify({ since: Date.now(), text: "Docker isn't running" }),
  );
  const page = (await text()).replaceAll("&#39;", "'");
  expect(page).toContain("The runner is off");
  expect(page).toContain("Docker isn't running");
  expect(page).toContain("plan limit is reached");
  expect(page).toContain("docker info failed");
});

it("shows every plan version with why it changed", async () => {
  d.ticket(17, "approval");
  d.plan(17);
  d.plan(
    17,
    { in_short: "Now with green." },
    { what_changed: "The color", why: "The project owner asked" },
  );
  const page = await text("/ticket/17");
  expect(page.indexOf("Plan v2")).toBeLessThan(page.indexOf("Plan v1"));
  for (const part of [
    "The color",
    "The project owner asked",
    "Price history",
    "saves centavos",
    "One table",
  ])
    expect(page).toContain(part);
});

it("says that a ticket doesn't exist", async () => {
  expect((await d.ask("/ticket/99")).status).toBe(404);
  expect((await d.ask("/ticket/17%20or%201")).status).toBe(404);
});

it("is still readable when there is nothing at all", async () => {
  expect(await text()).toContain("Nothing needs you");
});
