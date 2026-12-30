// Fills a dashboard with made-up tickets, to look at the pages: node local-agents/runner/dashboard/sample.ts
import { appendFileSync } from "node:fs";
import path from "node:path";

import { identity } from "../commands.ts";
import { Desk, mergeData } from "./testing.ts";

export function fill(d: Desk, pictures: Buffer[] = []) {
  const { store } = d;
  store.setMeta("worker", identity(process.pid));
  d.ticket(12, "merged", mergeData({ round: 1, risk: "low" }));
  store.addUsage(12, "architect", { tokens: 41_000, ms: 6 * 60_000 });
  store.addUsage(12, "developer", { tokens: 80_000, ms: 20 * 60_000 });

  d.ticket(
    17,
    "merge_approval",
    mergeData({ untested: ["AC-4: a second phone at the same time"] }),
  );
  d.plan(17);
  d.plan(
    17,
    {},
    {
      what_changed: "The price field opens with the number keys",
      why: "It is faster on a phone",
      asked_by: "the project owner",
    },
  );
  store.approve(17, 2);
  d.finding(17, {
    title: "A comma in the price is ignored",
    replies: [
      {
        by: "The developer agent",
        round: 1,
        text: "Valid. Fixed in `4e5f6a7`, and `price.test.ts` proves it.",
      },
      {
        by: "Code review",
        round: 2,
        text: "The fix is in the code and holds.",
      },
    ],
    status: "resolved",
  });
  d.finding(17, {
    private: true,
    status: "resolved",
    severity: "vuln",
    raised_by: "security",
    title: "Made-up example: an old page shows more than it should",
    body: "This text only shows how a private finding looks.",
    path: "src/example.ts",
    line: 3,
  });
  store.addUsage(17, "architect", { tokens: 52_000, ms: 7 * 60_000 });
  store.addUsage(17, "developer", { tokens: 120_000, ms: 31 * 60_000 });
  store.addUsage(17, "code-review", { tokens: 38_000, ms: 6 * 60_000 });
  pictures.forEach((p, i) =>
    d.screen(17, "9-qa-qa", `${i + 1}-price-page.png`, p),
  );

  d.ticket(21, "answers");
  d.questions(21);
  d.ticket(24, "approval");
  d.plan(24, {
    in_short:
      "The search box also finds products by category. Nothing changes for prices.",
  });
  d.ticket(26, "build", { round: 1, limit: 3 });
  store.setMeta("current", "26");
  store.startRun(store.ticket(26)!);
  d.ticket(30, "design_approval", {
    prUrl: "https://github.com/BoostFlame/luma-price/pull/102",
  });
  d.design(30, pictures);
  d.backlog(
    { number: 31 },
    { number: 33, labels: ["enhancement", "risk:low"] },
    { number: 34, labels: ["feature", "risk:medium"] },
    { number: 36, labels: ["feature", "risk:medium"], waitsFor: [34] },
    { number: 38, labels: ["design", "feature", "risk:low"] },
  );
  const log = [
    "2026-12-23 09:12  Ticket 26: is ready: Import prices from a file",
    "2026-12-23 09:13  Ticket 26: the architect agent started",
    "2026-12-23 09:19  Ticket 26: plan v1 is on the ticket",
    "2026-12-23 09:20  Ticket 26: the developer agent started",
    "2026-12-23 09:31  Ticket 26: 6 new tests fail as planned",
    "2026-12-23 08:58  Ticket 17: waits for the project owner to approve the merge",
  ];
  appendFileSync(path.join(d.home, "logs/runner.log"), `${log.join("\n")}\n`);
}

if (process.argv[1] === import.meta.filename) {
  const d = new Desk();
  await d.start(Number(process.env.PORT ?? 4748));
  fill(d);
  const code = d.dashboard.keys.oneTimeCode(d.store, Date.now() + 600_000);
  console.log(`${d.origin}/enter?code=${code}`);
  process.on("SIGINT", () => void d.remove());
}
