// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  answersOnly,
  built,
  CODE_FILE,
  finding,
  fixes,
  goodTicket,
  TEST_FILE,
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

const looks = (kind: "code-review" | "security" | "qa") =>
  w.callsOf(kind).map((c) => c.round);

describe("the reviewers", () => {
  it("all look at the same finished commit, and each posts one comment even with no findings", async () => {
    goodTicket(w);
    await w.run();
    await w.run();
    const head = ticket().data.head;
    expect(w.scans).toEqual([head]);
    expect(w.apps).toEqual([head]);
    expect([looks("code-review"), looks("security"), looks("qa")]).toEqual([
      [1],
      [1],
      [1],
    ]);
    const posts = w.posts(101);
    for (const name of ["Code review", "Security", "QA"])
      expect(
        posts.filter((p) => p.startsWith(`## ${name}, round 1`)),
        name,
      ).toHaveLength(1);
    expect(w.threads()).toEqual([]);
  });

  it("put each finding in its own thread, on the line when the PR changed it", async () => {
    goodTicket(w);
    const findings = [
      finding(),
      finding({ title: "Far away", path: "README.md", line: 1 }),
      finding({ title: "Everywhere", path: null, line: null }),
      finding({ title: "Line not in the PR", line: 80 }),
    ];
    w.round(1, "code-review", { answer: { verdict: "changes", findings } });
    w.round(
      2,
      "fix",
      fixes(2, {
        replies: [1, 2, 3, 4].map((n) => ({
          thread_id: `T${n}`,
          answer: "valid",
          reply: "Fixed.",
          commit: "{commit}",
          test: "adds",
          evidence: null,
        })),
      }),
    );
    await w.run();
    const threads = w.threads();
    expect(threads.map((t) => [t.path, t.line, t.subject_type])).toEqual([
      [CODE_FILE, 1, "line"],
      [CODE_FILE, null, "file"],
      [CODE_FILE, null, "file"],
      [CODE_FILE, null, "file"],
    ]);
    expect(threads[1]?.body).toContain("README.md:1");
    expect(threads.every((t) => t.resolved)).toBe(true);
    expect(step()).toBe("merged");
  });

  it("don't let QA start before both are clean", async () => {
    goodTicket(w);
    w.round(1, "security", {
      answer: { verdict: "changes", findings: [finding({ severity: "vuln" })] },
    });
    w.round(2, "fix", fixes(2));
    await w.run();
    expect(looks("qa")).toEqual([2]);
    expect(looks("code-review")).toEqual([1, 2]);
    expect(step()).toBe("merged");
  });

  it("ask only the one with a broken answer again", async () => {
    goodTicket(w);
    // It says a reply was checked, but there is no such thread.
    w.round(1, "security", {
      answer: {
        reply_checks: [{ thread_id: "T9", result: "holds", reason: "x" }],
      },
    });
    await w.run();
    expect(looks("code-review")).toEqual([1]);
    expect(looks("security")).toEqual([1, 1, 1]);
    expect(step()).toBe("needs_owner");
  });
});

describe("the fix loop", () => {
  it("posts the reply in the thread, closes it, and looks at the new commit again", async () => {
    goodTicket(w);
    w.round(1, "code-review", {
      answer: { verdict: "changes", findings: [finding()] },
    });
    w.round(2, "fix", fixes(2));
    await w.run();
    const [thread] = w.threads();
    expect(thread?.replies[0]).toContain("Fixed it.");
    expect(thread?.replies[0]).toContain(ticket().data.head?.slice(0, 7));
    expect(thread?.resolved).toBe(true);
    // The runner ran all five checks on the fixed commit itself, and every reviewer passed it.
    expect(w.checked.at(-1)).toBe(ticket().data.head);
    expect(ticket().data.looked).toEqual({
      "code-review": ticket().data.head,
      security: ticket().data.head,
      qa: ticket().data.head,
    });
    expect(w.callsOf("code-review")[1]?.prompt).toMatch(
      /Last commit you looked at[^\n]*[0-9a-f]{40}/,
    );
    expect(w.gh().merges).toEqual([{ number: 101, sha: ticket().data.head }]);
  });

  it("reopens a thread when the fix isn't there", async () => {
    goodTicket(w);
    w.round(1, "code-review", {
      answer: { verdict: "changes", findings: [finding()] },
    });
    w.round(2, "fix", fixes(2));
    w.round(2, "code-review", {
      answer: {
        verdict: "changes",
        reply_checks: [
          {
            thread_id: "T1",
            result: "does_not_hold",
            reason: "Nothing in sum.ts changed",
          },
        ],
      },
    });
    w.round(3, "fix", fixes(3));
    await w.run();
    const [thread] = w.threads();
    expect(thread?.replies.map((r) => r.split("\n")[0])).toEqual([
      expect.stringContaining("Fixed"),
      expect.stringContaining("Nothing in sum.ts changed"),
      expect.stringContaining("Fixed"),
    ]);
    expect(w.gh().actions).toEqual(
      expect.arrayContaining([
        expect.stringContaining("unresolveReviewThread"),
      ]),
    );
    expect(step()).toBe("merged");
  });

  it("doesn't accept a claimed fix without a commit of this run", async () => {
    goodTicket(w);
    w.round(1, "code-review", {
      answer: { verdict: "changes", findings: [finding()] },
    });
    w.round(
      2,
      "fix",
      answersOnly({ answer: "valid", commit: "c".repeat(40), test: "adds" }),
    );
    await w.run();
    expect(w.callsOf("fix")).toHaveLength(3);
    expect(w.callsOf("fix")[1]?.prompt).toContain(
      "isn't one of the new commits",
    );
    expect(step()).toBe("needs_owner");
    expect(w.threads()[0]?.resolved).toBe(false);
  });

  it("wants an answer for every open thread", async () => {
    goodTicket(w);
    w.round(1, "code-review", {
      answer: {
        verdict: "changes",
        findings: [finding(), finding({ title: "Another" })],
      },
    });
    w.round(2, "fix", fixes(2));
    await w.run();
    expect(w.callsOf("fix")[1]?.prompt).toContain("T2");
    expect(step()).toBe("needs_owner");
  });

  it("goes back when a reviewer rejects a 'not valid', and accepts a good one without new code", async () => {
    goodTicket(w);
    w.round(1, "code-review", {
      answer: { verdict: "changes", findings: [finding()] },
    });
    w.round(2, "fix", answersOnly({}));
    w.round(2, "code-review", {
      answer: {
        verdict: "changes",
        reply_checks: [
          {
            thread_id: "T1",
            result: "does_not_hold",
            reason: "Line 1 shows it",
          },
        ],
      },
    });
    w.round(3, "fix", answersOnly({ reply: "Line 1 is a type." }));
    await w.run();
    expect(step()).toBe("merged");
    expect(w.threads()[0]?.replies).toHaveLength(3);
    // No new commit, so the five checks weren't needed again.
    expect(w.checked).toHaveLength(1);
  });

  it("sends a suggestion back only in round 1", async () => {
    goodTicket(w);
    w.round(1, "code-review", {
      answer: {
        verdict: "changes",
        findings: [finding({ severity: "suggestion" })],
      },
    });
    w.round(2, "fix", fixes(2));
    w.round(2, "security", {
      answer: {
        verdict: "changes",
        findings: [finding({ severity: "suggestion", title: "A late idea" })],
      },
    });
    await w.run();
    await w.run();
    expect(step()).toBe("merged");
    expect(w.threads()).toHaveLength(1);
    expect(
      w.posts(101).find((p) => p.startsWith("## Security, round 2")),
    ).toContain("A late idea");
  });

  it("sends back a test change that Code review rejects", async () => {
    goodTicket(w);
    w.always({
      build: {
        write: {
          [CODE_FILE]: "export const sum = (a: number, b: number) => a + b;\n",
          [TEST_FILE]:
            'import { sum } from "./sum";\nit("adds", () => expect(sum(1, 1)).toBe(2));\n',
        },
        commits: [["feat(#7): add sum", [CODE_FILE, TEST_FILE]]],
        answer: built({
          test_changes: [
            { file: TEST_FILE, what: "Easier numbers.", why: "Simpler." },
          ],
        }),
      },
    });
    w.round(1, "code-review", {
      answer: {
        test_change_checks: [
          { file: TEST_FILE, result: "rejected", reason: "It checks less now" },
        ],
      },
    });
    w.round(2, "fix", answersOnly({}));
    await w.run();
    expect(w.threads()[0]?.body).toContain("It checks less now");
    expect(step()).toBe("merged");
  });

  it("wants Code review to judge every changed test", async () => {
    goodTicket(w);
    w.always({
      build: {
        write: {
          [CODE_FILE]: "export const sum = (a: number, b: number) => a + b;\n",
          [TEST_FILE]: "// nothing\n",
        },
        commits: [["feat(#7): add sum", [CODE_FILE, TEST_FILE]]],
        answer: built({
          test_changes: [{ file: TEST_FILE, what: "Gone.", why: "Simpler." }],
        }),
      },
    });
    w.round(1, "code-review", { answer: { test_change_checks: [] } });
    await w.run();
    expect(looks("code-review")).toHaveLength(3);
    expect(w.callsOf("code-review")[1]?.prompt).toContain(TEST_FILE);
    expect(step()).toBe("needs_owner");
  });

  it("goes back for a bug QA found, and all three look at the final commit", async () => {
    goodTicket(w);
    const bug = {
      title: "Wrong total",
      steps: ["Open the app", "Add 1 and 2"],
      expected: "3",
      actual: "4",
      screenshot: "total.png",
      path: null,
      line: null,
    };
    w.round(1, "qa", {
      answer: {
        verdict: "bugs",
        results: [
          { criterion: "AC-1", status: "fail", note: "4", screenshot: null },
        ],
        bugs: [bug],
      },
    });
    w.round(2, "fix", fixes(2));
    await w.run();
    expect(w.threads()[0]?.body).toMatch(
      /1\. Open the app[\s\S]*Expected[\s\S]*3[\s\S]*total\.png/,
    );
    expect([looks("code-review"), looks("security"), looks("qa")]).toEqual([
      [1, 2],
      [1, 2],
      [1, 2],
    ]);
    expect(step()).toBe("merged");
  });

  it("stops after round 3 and shows the project owner both sides", async () => {
    goodTicket(w);
    w.round(1, "code-review", {
      answer: { verdict: "changes", findings: [finding()] },
    });
    for (const round of [2, 3]) {
      w.round(
        round,
        "fix",
        answersOnly({ reply: `The developer's side ${round}` }),
      );
      w.round(round, "code-review", {
        answer: {
          verdict: "changes",
          reply_checks: [
            {
              thread_id: "T1",
              result: "does_not_hold",
              reason: `The reviewer's side ${round}`,
            },
          ],
        },
      });
    }
    await w.run();
    await w.run();
    expect(step()).toBe("merge_approval");
    expect(w.callsOf("fix")).toHaveLength(2);
    const card = w.posts(7).at(-1);
    expect(card).toContain("The developer's side 3");
    expect(card).toContain("The reviewer's side 3");
    expect(card).toContain(`luma merge 7 ${ticket().data.head}`);
    expect(w.gh().merges).toEqual([]);

    // The project owner decides to merge. QA still runs, because it hadn't looked yet.
    w.command("merge", 7, { commit: ticket().data.head });
    await w.run();
    expect(looks("qa")).toEqual([3]);
    expect(w.threads()[0]?.resolved).toBe(true);
    expect(w.threads()[0]?.replies.at(-1)).toContain("project owner decided");
    expect(step()).toBe("merged");
  });

  it("goes one more round when the project owner asks for a change after round 3", async () => {
    goodTicket(w);
    w.round(1, "code-review", {
      answer: { verdict: "changes", findings: [finding()] },
    });
    for (const round of [2, 3]) {
      w.round(round, "fix", answersOnly({}));
      w.round(round, "code-review", {
        answer: {
          verdict: "changes",
          reply_checks: [
            { thread_id: "T1", result: "does_not_hold", reason: "No" },
          ],
        },
      });
    }
    await w.run();
    w.round(4, "fix", fixes(4));
    w.command("changes", 7, { text: "Follow the reviewer" });
    await w.run();
    expect(w.callsOf("fix").at(-1)?.prompt).toContain("Follow the reviewer");
    expect(step()).toBe("merged");
  });

  it("goes back to the developer agent when a fix breaks a check", async () => {
    goodTicket(w);
    w.round(1, "code-review", {
      answer: { verdict: "changes", findings: [finding()] },
    });
    w.round(2, "fix", fixes(2));
    let runs = 0;
    w.checks = (job) =>
      w
        .goodChecks(job)
        .map((r) =>
          job.commands.length === 5 && r.name === "lint" && ++runs === 2
            ? { ...r, ok: false, log: "broken by the fix" }
            : r,
        );
    await w.run();
    expect(w.callsOf("fix")[1]?.prompt).toContain("broken by the fix");
    expect(w.threads()[0]?.resolved).toBe(false);
  });
});
