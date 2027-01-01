import path from "node:path";

import type { Plan } from "./render.ts";

export type WrittenTest = {
  criterion: string;
  file: string;
  name: string;
  expected_today: "fail" | "pass";
  expected_failure: string;
};
export type TestResult = {
  file: string;
  name: string;
  status: "passed" | "failed" | "skipped";
  message: string;
};
export type TestReport = {
  results: TestResult[];
  /** Files that couldn't even be loaded, with the reason. */
  broken: { file: string; message: string }[];
};

export const isE2e = (file: string) => file.startsWith("e2e/");
export const isTestFile = (file: string) =>
  isE2e(file) ||
  /\.(test|spec)\.[cm]?tsx?$/.test(file) ||
  /(^|\/)(__fixtures__|__snapshots__|test-utils)\//.test(file);

const colors = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");
const plain = (text: string) => text.replace(colors, "");
const inside = (file: string) =>
  path.isAbsolute(file) ? path.relative("/workspace", file) : file;

type VitestJson = {
  testResults?: {
    name: string;
    status: string;
    message?: string;
    assertionResults: {
      title: string;
      status: string;
      failureMessages?: string[];
    }[];
  }[];
};
type PlaywrightSuite = {
  file?: string;
  suites?: PlaywrightSuite[];
  specs?: {
    title: string;
    file: string;
    tests: { status: string; results: { errors?: { message?: string }[] }[] }[];
  }[];
};
type PlaywrightJson = {
  suites?: PlaywrightSuite[];
  errors?: { message?: string; location?: { file: string } }[];
};

export function readVitest(json: string): TestReport {
  const report: TestReport = { results: [], broken: [] };
  for (const file of (JSON.parse(json) as VitestJson).testResults ?? []) {
    const name = inside(file.name);
    if (file.status === "failed" && !file.assertionResults.length)
      report.broken.push({ file: name, message: plain(file.message ?? "") });
    for (const test of file.assertionResults)
      report.results.push({
        file: name,
        name: test.title,
        status:
          test.status === "passed" || test.status === "failed"
            ? test.status
            : "skipped",
        message: plain((test.failureMessages ?? []).join("\n")),
      });
  }
  return report;
}

/** Says for each database test file how many tests ran, so nobody has to guess if they were skipped. */
export function databaseTests({ results }: TestReport) {
  const files = new Map<string, { passed: number; skipped: number }>();
  for (const { file, status } of results) {
    if (!/\.db\.test\.tsx?$/.test(file) || status === "failed") continue;
    const count = files.get(file) ?? { passed: 0, skipped: 0 };
    count[status]++;
    files.set(file, count);
  }
  return [...files].map(([file, count]) => ({ file, ...count }));
}

export function readPlaywright(json: string): TestReport {
  const data = JSON.parse(json) as PlaywrightJson;
  const report: TestReport = {
    results: [],
    broken: (data.errors ?? []).map((e) => ({
      file: e.location ? inside(e.location.file) : "",
      message: plain(e.message ?? ""),
    })),
  };
  const walk = (suite: PlaywrightSuite) => {
    for (const spec of suite.specs ?? [])
      // One entry per screen size. "expected" covers a test marked as "should fail", so it counts as passed only when it ran clean.
      for (const test of spec.tests)
        report.results.push({
          file: spec.file.startsWith("e2e/") ? spec.file : `e2e/${spec.file}`,
          name: spec.title,
          status:
            test.status === "expected"
              ? "passed"
              : test.status === "skipped"
                ? "skipped"
                : "failed",
          message: plain(
            test.results
              .flatMap((r) => r.errors ?? [])
              .map((e) => e.message ?? "")
              .join("\n"),
          ),
        });
    suite.suites?.forEach(walk);
  };
  data.suites?.forEach(walk);
  return report;
}

/** The file a failed import points at, as it would be written in the plan. */
function missingFile(message: string, testFile: string): string | null {
  const found =
    /Failed to resolve import ["']([^"']+)["']/.exec(message) ??
    /Cannot find (?:module|package) ["']([^"']+)["']/.exec(message) ??
    /Failed to load url (\S+)/.exec(message);
  const target = found?.[1]?.split("?")[0];
  if (!target) return null;
  if (target.startsWith("@/")) return `src/${target.slice(2)}`;
  if (target.startsWith("/workspace/")) return inside(target);
  if (target.startsWith("/src/")) return target.slice(1);
  return target.startsWith(".")
    ? path.normalize(path.join(path.dirname(testFile), target))
    : target;
}
const noExtension = (file: string) =>
  file.replace(/\.[cm]?[jt]sx?$/, "").replace(/\/index$/, "");

const MISTAKES =
  /SyntaxError|Transform failed|Parse error|Unexpected token|ReferenceError|is not defined|ECONNREFUSED|Hook timed out|browserType\.launch|Executable doesn't exist|Test timeout .* while (setting up|running "before)/i;

/** Problems with the tests as written, before the code exists. An empty list means they can be trusted. */
export function checkFailing(
  plan: Plan,
  written: WrittenTest[],
  report: TestReport,
  changed: string[],
  sources: Map<string, string>,
): string[] {
  const found: string[] = [];
  const others = changed.filter((file) => !isTestFile(file));
  if (others.length)
    found.push(
      `Only tests may change in this run, but these files changed too: ${others.join(", ")}`,
    );
  for (const row of plan.tests.filter((t) => t.type !== "screenshot"))
    if (
      !written.some((t) => t.criterion === row.criterion && t.file === row.file)
    )
      found.push(
        `The planned test for ${row.criterion} in ${row.file} wasn't written`,
      );
  const toAdd = new Set(
    plan.files
      .filter((f) => f.action === "add")
      .map((f) => noExtension(f.path)),
  );

  for (const test of written) {
    const label = `"${test.name}" (${test.file})`;
    // The plan decides which tests may pass today, not the developer agent.
    const mayPass = plan.tests.some(
      (t) =>
        t.criterion === test.criterion &&
        t.file === test.file &&
        t.expected_today === "pass",
    );
    if (test.expected_today === "pass" && !mayPass) {
      found.push(
        `${label} is marked as passing today, but the plan says it must fail`,
      );
      continue;
    }
    const broken = report.broken.find(
      (b) => b.file === test.file || b.file === "",
    );
    if (broken) {
      const missing = missingFile(broken.message, test.file);
      if (!missing || !toAdd.has(noExtension(missing)))
        found.push(
          `${test.file} couldn't be loaded, and not because of a file the plan adds: ${broken.message.split("\n")[0]}`,
        );
      else if (!sources.get(test.file)?.includes(test.name))
        found.push(`${label} isn't in the file`);
      continue;
    }
    const results = report.results.filter(
      (r) => r.file === test.file && r.name === test.name,
    );
    if (!results.length) {
      found.push(`${label} didn't run`);
      continue;
    }
    for (const result of results) {
      if (result.status === "skipped") found.push(`${label} was skipped`);
      else if (test.expected_today === "pass") {
        if (result.status === "failed")
          found.push(
            `${label} should pass today but fails: ${result.message.split("\n")[0]}`,
          );
      } else if (result.status === "passed" && !passesSomewhereElse(results))
        found.push(
          `${label} already passes, so it doesn't show that the feature is missing`,
        );
      else if (result.status === "failed" && MISTAKES.test(result.message)) {
        const missing = missingFile(result.message, test.file);
        if (!missing || !toAdd.has(noExtension(missing)))
          found.push(
            `${label} fails because of a mistake in the test or its setup: ${result.message.split("\n")[0]}`,
          );
      }
    }
  }
  return [...new Set(found)];
}
/** A browser test runs on two screen sizes. One that fails on either shows the feature is missing. */
const passesSomewhereElse = (results: TestResult[]) =>
  results.some((r) => r.status === "failed");

/** Planned tests that don't pass once the code is written. */
export function checkPassing(
  written: WrittenTest[],
  report: TestReport,
): string[] {
  return written.flatMap((test) => {
    const results = report.results.filter(
      (r) => r.file === test.file && r.name === test.name,
    );
    if (!results.length)
      return [`The planned test "${test.name}" (${test.file}) no longer runs`];
    const bad = results.find((r) => r.status !== "passed");
    return bad
      ? [
          `The planned test "${test.name}" (${test.file}) is ${bad.status}: ${bad.message.split("\n")[0]}`,
        ]
      : [];
  });
}
