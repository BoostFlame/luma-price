// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  checkFailing,
  checkPassing,
  databaseTests,
  isTestFile,
  readPlaywright,
  readVitest,
  type TestReport,
  type WrittenTest,
} from "./planned-tests.ts";
import type { Plan } from "./render.ts";
import { plan as fullPlan } from "./testing/world.ts";

const FILE = "src/lib/sum.test.ts";
const plan = (expected_today: "fail" | "pass" = "fail") => {
  const made = fullPlan().plan as Plan;
  return { ...made, tests: made.tests.map((t) => ({ ...t, expected_today })) };
};
const test: WrittenTest = {
  criterion: "AC-1",
  file: FILE,
  name: "adds",
  expected_today: "fail",
  expected_failure: "",
};
const ran = (
  status: "passed" | "failed" | "skipped",
  message = "",
  name = "adds",
): TestReport => ({
  results: [{ file: FILE, name, status, message }],
  broken: [],
});
const broken = (message: string): TestReport => ({
  results: [],
  broken: [{ file: FILE, message }],
});
const check = (
  report: TestReport,
  options: {
    tests?: WrittenTest[];
    changed?: string[];
    plan?: Plan;
    source?: string;
  } = {},
) =>
  checkFailing(
    options.plan ?? plan(),
    options.tests ?? [test],
    report,
    options.changed ?? [FILE],
    new Map([[FILE, options.source ?? 'it("adds"']]),
  );

describe("new tests before the code exists", () => {
  it.each([
    [
      "a failed expectation",
      ran("failed", "AssertionError: expected 1 to be 2"),
    ],
    [
      "a file the plan adds",
      broken(
        'Error: Failed to resolve import "./sum" from "src/lib/sum.test.ts"',
      ),
    ],
    [
      "the same file by its alias",
      broken('Error: Failed to resolve import "@/lib/sum" from "x"'),
    ],
  ])("accepts %s", (_, report) => expect(check(report)).toEqual([]));

  it.each([
    ["passes already", ran("passed"), "already passes"],
    ["is skipped", ran("skipped"), "was skipped"],
    ["didn't run", ran("failed", "", "other"), "didn't run"],
    [
      "has a typo",
      ran("failed", "ReferenceError: summ is not defined"),
      "mistake in the test",
    ],
    [
      "can't be read",
      broken("SyntaxError: Unexpected token"),
      "couldn't be loaded",
    ],
    [
      "imports a file nobody planned",
      broken('Failed to resolve import "./summ" from "x"'),
      "couldn't be loaded",
    ],
    [
      "can't reach the database",
      ran("failed", "connect ECONNREFUSED 127.0.0.1:54321"),
      "mistake in the test",
    ],
  ])("refuses a test that %s", (_, report, problem) =>
    expect(check(report).join()).toContain(problem),
  );

  it("refuses a test that isn't in the file that couldn't be loaded", () => {
    expect(
      check(broken('Failed to resolve import "./sum" from "x"'), {
        source: "",
      }).join(),
    ).toContain("isn't in the file");
  });
  it("lets only the plan decide that a test may pass today", () => {
    const passes = { ...test, expected_today: "pass" as const };
    expect(check(ran("passed"), { tests: [passes] }).join()).toContain(
      "the plan says it must fail",
    );
    expect(
      check(ran("passed"), { tests: [passes], plan: plan("pass") }),
    ).toEqual([]);
  });
  it("refuses app code, and planned tests that weren't written", () => {
    expect(
      check(ran("failed"), { changed: [FILE, "src/lib/sum.ts"] }).join(),
    ).toContain("src/lib/sum.ts");
    expect(check(ran("failed"), { tests: [] }).join()).toContain(
      "wasn't written",
    );
  });
});

it("wants every planned test to pass once the code is written", () => {
  expect(checkPassing([test], ran("passed"))).toEqual([]);
  expect(checkPassing([test], ran("skipped")).join()).toContain("is skipped");
  expect(checkPassing([test], ran("passed", "", "other")).join()).toContain(
    "no longer runs",
  );
});

it("reads the results of both test tools", () => {
  const unit = {
    testResults: [
      {
        name: `/workspace/${FILE}`,
        status: "failed",
        assertionResults: [
          {
            title: "adds",
            status: "failed",
            failureMessages: ["\u001b[31mno\u001b[39m"],
          },
        ],
      },
    ],
  };
  expect(readVitest(JSON.stringify(unit)).results).toEqual([
    { file: FILE, name: "adds", status: "failed", message: "no" },
  ]);
  const e2e = {
    suites: [
      {
        suites: [
          {
            specs: [
              {
                title: "opens",
                file: "home.spec.ts",
                tests: [
                  {
                    status: "unexpected",
                    results: [{ errors: [{ message: "no" }] }],
                  },
                  { status: "expected", results: [] },
                ],
              },
            ],
          },
        ],
      },
    ],
    errors: [{ message: "bad" }],
  };
  const read = readPlaywright(JSON.stringify(e2e));
  expect(read.results.map((r) => [r.file, r.status])).toEqual([
    ["e2e/home.spec.ts", "failed"],
    ["e2e/home.spec.ts", "passed"],
  ]);
  expect(read.broken).toEqual([{ file: "", message: "bad" }]);
});

it("knows which files are tests", () => {
  for (const file of [
    FILE,
    "e2e/home.spec.ts",
    "e2e/helpers.ts",
    "src/a.test.tsx",
    "src/__fixtures__/a.json",
  ])
    expect(isTestFile(file), file).toBe(true);
  for (const file of [
    "src/lib/sum.ts",
    "src/test.ts",
    "vitest.config.mts",
    "src/latest.ts",
  ])
    expect(isTestFile(file), file).toBe(false);
});

it("counts the database tests that ran and the ones that were skipped", () => {
  const result = (file: string, status: "passed" | "skipped") => ({
    ...{ file, name: "x", status, message: "" },
  });
  expect(
    databaseTests({
      broken: [],
      results: [
        result("src/a.db.test.ts", "passed"),
        result("src/a.db.test.ts", "passed"),
        result("src/b.db.test.ts", "skipped"),
        result("src/c.test.ts", "passed"),
      ],
    }),
  ).toEqual([
    { file: "src/a.db.test.ts", passed: 2, skipped: 0 },
    { file: "src/b.db.test.ts", passed: 0, skipped: 1 },
  ]);
});
