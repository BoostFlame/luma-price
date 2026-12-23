// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CODE_FILE,
  finding,
  fixes,
  goodTicket,
  TEST_FILE,
  World,
  writesCode,
} from "./testing/world.ts";

vi.setConfig({ testTimeout: 180_000 });
let w: World;
beforeEach(() => {
  w = new World();
});
afterEach(() => w.remove());
const ticket = () => w.store.ticket(7)!;
const step = () => ticket()?.step;

const BRANCH = "feature/7-add-sum-helper";
const approve = (commit = ticket().data.head) =>
  w.command("merge", 7, { commit });

describe("when the project owner is asked", () => {
  it.each<[string, () => void, string]>([
    [
      "a risky file",
      () => {
        goodTicket(w);
        w.always({
          build: {
            ...writesCode(),
            write: { ...writesCode().write, "package.json": "{}\n" },
            commits: [
              ["feat(#7): add sum", [CODE_FILE, TEST_FILE, "package.json"]],
            ],
          },
        });
      },
      "package.json",
    ],
    [
      "a reviewer that raises the risk",
      () => {
        goodTicket(w);
        w.round(1, "security", {
          answer: { risk: "high", risk_reason: "It touches login" },
        });
      },
      "It touches login",
    ],
    [
      "a doubt of the merge agent",
      () => {
        goodTicket(w);
        w.round(1, "merge", {
          answer: {
            decision: "ask_owner",
            reasons: [
              { reason: "Twice as big as planned", evidence: "sum.ts" },
            ],
          },
        });
      },
      "Twice as big as planned",
    ],
    [
      "a criterion QA couldn't test",
      () => {
        goodTicket(w);
        w.round(1, "qa", {
          answer: {
            verdict: "bugs",
            results: [
              {
                criterion: "AC-1",
                status: "not_tested",
                note: "No sample data",
                screenshot: null,
              },
            ],
          },
        });
      },
      "No sample data",
    ],
    [
      "the label for a person",
      () =>
        goodTicket(w, {
          labels: ["feature", "risk:low", "needs-human-review"],
        }),
      "needs-human-review",
    ],
  ])(
    "because of %s, it waits with a card and merges after the approval",
    async (_, start, reason) => {
      start();
      await w.run();
      await w.run();
      expect(step()).toBe("merge_approval");
      expect(w.gh().merges).toEqual([]);
      const card = w.posts(7).at(-1);
      expect(card).toContain(reason);
      expect(card).toContain("Prices can be added.");
      expect(card).toContain("https://github.example/pull/101");
      approve();
      await w.run();
      expect(step()).toBe("merged");
      expect(w.gh().merges).toHaveLength(1);
    },
  );

  it("the merge agent can't take away a reason", async () => {
    goodTicket(w, { labels: ["feature", "risk:high"] });
    w.round(1, "merge", { answer: { decision: "no_doubt" } });
    await w.run();
    w.command("approve", 7, { version: 1 });
    await w.run();
    expect(step()).toBe("merge_approval");
  });

  it("refuses the approval of an old or unknown commit", async () => {
    goodTicket(w, { labels: ["feature", "risk:low", "needs-human-review"] });
    await w.run();
    const old = ticket().data.head!;
    w.round(2, "fix", fixes(2, { replies: [] }));
    w.command("changes", 7, { text: "Make it green" });
    await w.run();
    expect(step()).toBe("merge_approval");
    for (const commit of [old, "abcdef1", ticket().data.head!.slice(0, 5)]) {
      const key = approve(commit);
      await w.run();
      expect(w.store.eventResult(key)).toContain("Not approved");
    }
    expect(w.gh().merges).toEqual([]);
    approve();
    await w.run();
    expect(w.gh().merges).toEqual([{ number: 101, sha: ticket().data.head }]);
  });

  it("asks again for a reason that came after the approval", async () => {
    goodTicket(w, { labels: ["feature", "risk:low", "needs-human-review"] });
    await w.run();
    // The label for high risk arrives between the card and the approval.
    w.changeGh((s) => s.issues[0]?.labels.push({ name: "risk:high" }));
    approve();
    await w.run();
    expect(step()).toBe("merge_approval");
    expect(w.gh().merges).toEqual([]);
  });

  it("checks a commit that arrives during the wait from the start", async () => {
    goodTicket(w, { labels: ["feature", "risk:low", "needs-human-review"] });
    await w.run();
    const approved = ticket().data.head!;
    const added = w.pushTo(BRANCH, { "src/lib/extra.ts": "export {};\n" });
    approve(approved);
    await w.run();
    expect(w.gh().merges).toEqual([]);
    expect(step()).toBe("merge_approval");
    expect(ticket().data.head).toBe(added);
    expect(w.checked.at(-1)).toBe(added);
    expect(w.callsOf("security").at(-1)?.round).toBe(2);
    expect(ticket().data.looked).toMatchObject({
      "code-review": added,
      security: added,
      qa: added,
    });
  });

  it("doesn't merge over a thread that a person opened", async () => {
    goodTicket(w, { labels: ["feature", "risk:low", "needs-human-review"] });
    await w.run();
    w.changeGh((s) =>
      s.reviewComments.push({
        id: 900,
        pr: 101,
        body: "Why?",
        path: CODE_FILE,
        line: 1,
        subject_type: "line",
        user: { login: "BoostFlame" },
      }),
    );
    approve();
    await w.run();
    expect(step()).toBe("needs_owner");
    expect(w.gh().merges).toEqual([]);
  });

  it("stops at a conflict", async () => {
    goodTicket(w);
    w.changeGh((s) => (s.mergeable = false));
    await w.run();
    expect(step()).toBe("needs_owner");
    expect(ticket().note).toContain("conflict");
    expect(w.gh().merges).toEqual([]);
  });
});

describe("GitHub's own checks", () => {
  const ci = (
    kind: "pass" | "refused" | "failed" | "unclear" | "pending" | "skipped",
  ) => w.changeGh((s) => (s.ci = kind));
  const noRules = (rules: "none" | "private" = "none") =>
    w.changeGh((s) => (s.rules = rules));

  it("start only at the end: the PR stays a draft until then", async () => {
    goodTicket(w);
    w.round(1, "code-review", {
      answer: { verdict: "changes", findings: [finding()] },
    });
    w.round(2, "fix", fixes(2));
    await w.run();
    expect(
      w.gh().actions.filter((a) => a.startsWith("markPullRequestReady")),
    ).toHaveLength(1);
  });

  it.each(["none", "private"] as const)(
    "aren't needed when GitHub refuses to start them and has no rules (%s), and the PR says so",
    async (rules) => {
      goodTicket(w);
      ci("refused");
      noRules(rules);
      await w.run();
      await w.run();
      expect(step()).toBe("merged");
      expect(w.posts(101).at(-1)).toContain("GitHub didn't start its checks");
      // master hasn't moved, so the ticket's own checks already cover the merged result.
      expect(w.checked).toHaveLength(1);
    },
  );

  it("are needed when the rules on master ask for them, even if GitHub refuses to start them", async () => {
    goodTicket(w);
    ci("refused");
    await w.run();
    expect(step()).toBe("needs_owner");
    expect(ticket().note).toContain("GitHub blocks this merge");
    expect(w.gh().actions.filter((a) => a.startsWith("merge:"))).toEqual([]);
    expect(w.posts(101).join()).not.toContain("GitHub didn't start its checks");
    ci("pass");
    w.command("retry", 7);
    await w.run();
    expect(step()).toBe("merged");
  });

  it("test the merged result when GitHub refuses and master moved", async () => {
    goodTicket(w, { labels: ["feature", "risk:low", "needs-human-review"] });
    ci("refused");
    noRules();
    await w.run();
    w.pushTo("master", { "src/lib/other.ts": "export {};\n" });
    approve();
    await w.run();
    expect(step()).toBe("merged");
    expect(w.checked).toHaveLength(2);
    expect(w.checked[1]).not.toBe(ticket().data.head);
    // What was tested never touched the ticket's branch.
    expect(await w.remote(BRANCH)).toBe(ticket().data.head);
  });

  it("don't merge when the clash with master only shows in the checks", async () => {
    goodTicket(w, { labels: ["feature", "risk:low", "needs-human-review"] });
    ci("refused");
    noRules();
    await w.run();
    w.pushTo("master", { "src/lib/other.ts": "export {};\n" });
    const head = ticket().data.head;
    w.checks = (job) =>
      w
        .goodChecks(job)
        .map((r) =>
          job.commit !== head && r.name === "typecheck"
            ? { ...r, ok: false, log: "sum has two shapes" }
            : r,
        );
    approve();
    await w.run();
    expect(step()).toBe("needs_owner");
    expect(ticket().note).toContain("sum has two shapes");
    expect(w.gh().merges).toEqual([]);
  });

  it("don't merge when master changed the same lines", async () => {
    goodTicket(w, { labels: ["feature", "risk:low", "needs-human-review"] });
    ci("refused");
    noRules();
    await w.run();
    w.pushTo("master", { [CODE_FILE]: "export const sum = 1;\n" });
    approve();
    await w.run();
    expect(step()).toBe("needs_owner");
    expect(ticket().note).toContain("conflict");
    expect(w.gh().merges).toEqual([]);
  });

  it("test again when master moves during the run", async () => {
    goodTicket(w, { labels: ["feature", "risk:low", "needs-human-review"] });
    ci("refused");
    noRules();
    await w.run();
    w.pushTo("master", { "src/lib/other.ts": "export {};\n" });
    let moved = false;
    w.checks = (job) => {
      if (!moved) w.pushTo("master", { "src/lib/later.ts": "export {};\n" });
      moved = true;
      return w.goodChecks(job);
    };
    approve();
    await w.run();
    expect(step()).toBe("merged");
    expect(w.checked).toHaveLength(3);
  });

  it.each(["failed", "unclear"] as const)(
    "stop the merge when they are %s",
    async (kind) => {
      goodTicket(w);
      ci(kind);
      await w.run();
      expect(step()).toBe("needs_owner");
      expect(ticket().note).toContain("e2e");
      const key = approve();
      await w.run();
      expect(w.store.eventResult(key)).toContain("isn't waiting");
      expect(w.gh().merges).toEqual([]);

      // After a new run on GitHub that passes, retry goes on from there.
      w.changeGh((s) => (s.ci = "pass"));
      w.command("retry", 7);
      await w.run();
      expect(step()).toBe("merged");
    },
  );

  it.each(["pending", "skipped"] as const)(
    "are waited for while %s, and never forever",
    async (kind) => {
      goodTicket(w);
      ci(kind);
      await w.run();
      expect(step()).toBe("github_checks");
      expect(w.gh().merges).toEqual([]);
      w.clock += 2 * 60 * 60_000;
      await w.run();
      expect(step()).toBe("needs_owner");
    },
  );
});
