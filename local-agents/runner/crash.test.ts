// @vitest-environment node
import { expect, it, vi } from "vitest";

import {
  Crash,
  elsewhere,
  finding,
  fixes,
  plan,
  World,
  writesCode,
  writesTests,
} from "./testing/world.ts";

vi.setConfig({ testTimeout: 600_000 });

/** A ticket that goes through everything: a finding, a fix, a new ticket, an approval and a merge. */
function start(w: World) {
  w.addIssue(7, { labels: ["feature", "risk:low", "needs-human-review"] });
  w.always({
    architect: { answer: plan() },
    tests: writesTests,
    build: writesCode(),
  });
  w.round(1, "code-review", {
    answer: {
      verdict: "changes",
      findings: [finding()],
      maybe_elsewhere: [elsewhere()],
    },
  });
  w.round(1, "product-owner", {
    answer: {
      decisions: [
        {
          finding_ids: ["T2"],
          answer: "new_ticket",
          reason: "Real",
          thread_reply: "Tracked in ticket {ticket}, not fixed here.",
          urgent: false,
          urgent_reason: null,
          duplicate_of: null,
          ticket: {
            title: "Faster",
            type: "bug",
            risk: "low",
            risk_reason: "Small",
            spec: null,
            design: false,
            body: "## What",
          },
        },
      ],
    },
  });
  w.round(2, "fix", fixes(2));
  w.changeGh((s) => (s.ci = "refused"));
}
async function finish(w: World) {
  await w.run();
  if (w.store.ticket(7)?.step === "merge_approval") {
    w.pushTo("master", { "other.txt": "x\n" });
    w.command("merge", 7, { commit: w.store.ticket(7)?.data.head });
  }
  await w.run();
  await w.run();
}
/** The first line, without commit hashes: they depend on the time. */
const first = (text: string) =>
  text.split("\n")[0]?.replace(/[0-9a-f]{40}/g, "HASH");
const seen = (w: World) => {
  const gh = w.gh();
  return {
    step: w.store.ticket(7)?.step,
    ticketPosts: w
      .posts(7)
      .map((p) => first(p))
      .sort(),
    prPosts: w
      .posts(101)
      .map((p) => first(p))
      .sort(),
    threads: w
      .threads()
      .map((t) => [t.body.split("\n")[0], t.replies.length, t.resolved]),
    prs: gh.prs.length,
    issues: gh.issues.length,
    merges: gh.merges.length,
  };
};

it("a restart at any saved point ends the same, with nothing done twice", async () => {
  const w = new World();
  start(w);
  await finish(w);
  const expected = seen(w);
  const { points } = w;
  const calls = w.allCalls().length;
  expect(expected).toMatchObject({
    step: "merged",
    prs: 1,
    issues: 2,
    merges: 1,
  });
  expect(expected.threads.map((t) => t.slice(1))).toEqual([
    [1, true],
    [1, true],
  ]);
  expect(new Set(points)).toEqual(
    new Set([
      "agent finished",
      "answer saved",
      "posted",
      "checks finished",
      "pushed",
      "pr created",
      "scan finished",
      "ticket created",
      "marked ready",
      "merged",
    ]),
  );
  w.remove();

  const crashAt = async (index: number, point: string) => {
    const other = new World();
    try {
      start(other);
      other.crashAt = index;
      let crashed = false;
      try {
        await finish(other);
      } catch (error) {
        if (!(error instanceof Crash)) throw error;
        crashed = true;
      }
      expect(crashed, `${index} ${point}`).toBe(true);
      other.restart();
      await finish(other);
      expect(seen(other), `after a crash at ${point} (${index})`).toEqual(
        expected,
      );
      // Only an agent whose answer wasn't saved yet runs again.
      expect(other.allCalls().length - calls, point).toBeLessThanOrEqual(
        point === "agent finished" ? 1 : 0,
      );
    } finally {
      other.remove();
    }
  };
  const left = [...points.entries()];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let next = left.shift(); next; next = left.shift())
        await crashAt(...next);
    }),
  );
});
