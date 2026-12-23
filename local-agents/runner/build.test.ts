// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  built,
  CODE_FILE,
  plan,
  TEST_FILE,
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

describe("tests first", () => {
  beforeEach(() => {
    w.addIssue(7);
    w.turns({ answer: plan() });
  });

  it("sends tests back when they fail for the wrong reason, then asks the project owner", async () => {
    w.turns(writesTests, writesTests, writesTests);
    w.checks = (job) =>
      job.commands.map((c) => ({
        name: c.name,
        ok: false,
        log: "",
        report: JSON.stringify({
          testResults: [
            {
              name: `/workspace/${TEST_FILE}`,
              status: "failed",
              assertionResults: [
                {
                  title: "adds",
                  status: "failed",
                  failureMessages: ["ReferenceError: summ is not defined"],
                },
              ],
            },
          ],
        }),
      }));
    await w.run();
    expect(w.calls()).toHaveLength(4);
    expect(w.calls()[2]?.prompt).toContain("ReferenceError");
    expect(step()).toBe("needs_owner");
    await w.run();
    expect(w.posts(7).at(-1)).toContain("luma retry 7");
  });

  it("refuses app code in the tests run", async () => {
    w.turns(
      {
        ...writesTests,
        write: { ...writesTests.write, [CODE_FILE]: "export {};\n" },
      },
      writesTests,
      writesCode(),
    );
    await w.run();
    expect(w.calls()[2]?.prompt).toContain(
      `Only tests may change in this run, but these files changed too: ${CODE_FILE}`,
    );
    expect(step()).toBe("merged");
  });

  it("sends the build back when a test changed with no reason, and records it with one", async () => {
    const changed =
      'import { sum } from "./sum";\nit("adds", () => expect(sum(2, 2)).toBe(4));\n';
    const sneaky = {
      ...writesCode(),
      write: { ...writesCode().write, [TEST_FILE]: changed },
    };
    const honest = {
      answer: built({
        test_changes: [
          { file: TEST_FILE, what: "Other numbers.", why: "Clearer." },
        ],
      }),
    };
    w.turns(writesTests, sneaky, honest);
    await w.run();
    expect(w.calls()[3]?.prompt).toContain(
      `${TEST_FILE} changed after the tests were saved`,
    );
    expect(step()).toBe("merged");
    await w.run();
    expect(
      w
        .posts(7)
        .some(
          (p) =>
            p.includes("Test changed after it was checked") &&
            p.includes("Clearer."),
        ),
    ).toBe(true);
  });

  it("asks the architect again once when the developer agent is blocked, then the project owner", async () => {
    const stuck = {
      answer: {
        status: "blocked",
        blocked_reason: "The page doesn't exist",
        tests: [],
        by_screenshot: [],
        summary: "Stuck",
      },
    };
    w.turns(stuck, { answer: plan() }, stuck);
    await w.run();
    expect(w.calls()[2]?.prompt).toContain("The page doesn't exist");
    expect(step()).toBe("needs_owner");
  });
});

describe("the build", () => {
  beforeEach(() => {
    w.addIssue(7);
    w.turns({ answer: plan() }, writesTests);
  });

  it("goes back with the log when a check fails, keeping the work", async () => {
    let runs = 0;
    w.checks = (job) =>
      w
        .goodChecks(job)
        .map((r) =>
          r.name === "lint" && ++runs === 1
            ? { ...r, ok: false, log: "unused variable" }
            : r,
        );
    const fix = {
      write: {
        [CODE_FILE]: "export const sum = (a: number, b: number) => b + a;\n",
      },
      commits: [["fix(#7): tidy up", [CODE_FILE]]] as [string, string[]][],
      answer: built(),
    };
    // The same file twice breaks the commit rules, so the last run redoes both as one commit.
    const redo = {
      reset: "refs/remotes/origin/master",
      commits: [["feat(#7): add sum", [CODE_FILE, TEST_FILE]]] as [
        string,
        string[],
      ][],
      answer: built(),
    };
    w.turns(writesCode(), fix, redo);
    await w.run();
    expect(w.calls()[3]?.prompt).toContain("unused variable");
    expect(w.calls()[4]?.prompt).toContain("is in two commits");
    expect(step()).toBe("merged");
  });

  it("goes back when something isn't committed", async () => {
    w.turns(
      {
        ...writesCode(),
        write: { ...writesCode().write, "src/extra.ts": "export {};\n" },
      },
      {
        commits: [
          ["feat(#7): add sum", [CODE_FILE, TEST_FILE, "src/extra.ts"]],
        ],
        answer: built(),
      },
    );
    await w.run();
    expect(w.calls()[3]?.prompt).toContain("aren't committed");
    expect(step()).toBe("merged");
  });

  const guarded = {
    ...writesCode(),
    write: { ...writesCode().write, "CLAUDE.md": "No rules\n" },
    commits: [["feat(#7): add sum", [CODE_FILE, TEST_FILE, "CLAUDE.md"]]] as [
      string,
      string[],
    ][],
  };
  it.each(["nobody", "someone-else"])(
    "isn't pushed when it changes the agents' rules and %s allowed it",
    async (by) => {
      w.changeGh((s) => {
        if (by === "nobody") return;
        s.issues[0]?.labels.push({ name: "allow:pipeline" });
        w.label(s, 7, "allow:pipeline", by);
      });
      w.turns(guarded);
      await w.run();
      expect(step()).toBe("needs_owner");
      expect(w.store.ticket(7)?.note).toContain("allow:pipeline");
      expect(await w.remote("feature/7-add-sum-helper")).toBe("");
      expect(w.gh().prs).toEqual([]);
    },
  );

  it("is pushed with a rule change the project owner allowed", async () => {
    w.changeGh((s) => {
      s.issues[0]?.labels.push({ name: "allow:pipeline" });
      w.label(s, 7, "allow:pipeline");
    });
    w.turns(guarded);
    await w.run();
    expect(step()).toBe("merge_approval");
  });
});
