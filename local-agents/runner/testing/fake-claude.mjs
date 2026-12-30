#!/usr/bin/env node
// Stands in for `claude`. Works out which agent it is from the answer format. The architect and
// the developer's first runs take the next scripted turn. Everyone else is scripted per round,
// and answers "all fine" when nothing is scripted. Settings come from the file in FAKE_CLAUDE.
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

const file = process.env.FAKE_CLAUDE;
const args = process.argv.slice(2);
const schema = args[args.indexOf("--json-schema") + 1];
const prompt = readFileSync(0, "utf8");
const has = (field) => schema.includes(`"${field}"`);
const kind = has("version_note")
  ? "architect"
  : has("lowest_contrast")
    ? "designer"
    : has("by_screenshot")
      ? "tests"
      : has("handoff")
        ? prompt.includes("**fix** run")
          ? "fix"
          : "build"
        : has("test_change_checks")
          ? "code-review"
          : has("dismissed")
            ? "security"
            : has("finding_ids")
              ? "product-owner"
              : has("agent_conclusions")
                ? "merge"
                : "qa";
const round = Number(/^Round: (\d+)/m.exec(prompt)?.[1] ?? 0);
// One line per call: two agents can run at the same time.
appendFileSync(
  `${file}.calls`,
  `${JSON.stringify({ kind, round, args, prompt })}\n`,
);
const script = JSON.parse(readFileSync(file, "utf8"));
const input = (name) => {
  const path = join(process.env.INPUT, name);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
};
const json = (name) => JSON.parse(input(name) ?? "null");
const git = (...a) => execFileSync("git", a).toString().trim();

function fine() {
  const reply_checks = (json("threads.json") ?? [])
    .filter((t) => t.raised_by === kind && t.needs_check)
    .map((t) => ({
      thread_id: t.thread_id,
      result: "holds",
      reason: "It is in the code",
    }));
  const review = {
    verdict: "approve",
    risk: "low",
    risk_reason: "Small",
    findings: [],
    reply_checks,
    maybe_elsewhere: [],
    summary: "Looked at everything.",
  };
  if (kind === "code-review")
    return {
      ...review,
      test_change_checks: (json("departures.json")?.test_changes ?? []).map(
        (c) => ({ file: c.file, result: "accepted", reason: "Fair" }),
      ),
    };
  if (kind === "security")
    return {
      ...review,
      scanners: [{ name: "gitleaks", ran: true }],
      dismissed: [],
    };
  if (kind === "qa") {
    const ids = [
      ...new Set(input("ticket.md").match(/\bAC-\d+\b/g) ?? ["AC-1"]),
    ];
    return {
      verdict: "pass",
      results: ids.map((criterion) => ({
        criterion,
        status: "pass",
        note: "Works",
        screenshot: null,
      })),
      bugs: [],
      reply_checks,
      maybe_elsewhere: [],
      summary: "Used the app.",
    };
  }
  if (kind === "merge")
    return {
      decision: "no_doubt",
      commit: json("pr.json").commit,
      reasons: [],
      what_changed: "Prices can be added.",
      agent_conclusions: { code_review: "Fine", security: "Fine", qa: "Fine" },
    };
  if (kind === "product-owner")
    return {
      decisions: json("findings.json").map((f) => ({
        finding_ids: [f.finding_id],
        answer: "not_a_problem",
        reason: "Fine",
        thread_reply: "Not a real problem.",
        urgent: false,
        urgent_reason: null,
        duplicate_of: null,
        ticket: null,
      })),
      summary: "Settled.",
    };
  return null;
}

const scripted = script.rounds[kind]?.[round];
const turn =
  scripted ??
  script.always[kind] ??
  (["architect", "tests", "build"].includes(kind)
    ? script.turns.shift()
    : { answer: {} });
if (!turn) {
  console.error("fake claude has no turn left");
  process.exit(1);
}
if (["architect", "tests", "build"].includes(kind) && !scripted)
  writeFileSync(file, JSON.stringify(script));
const print = (message) => console.log(JSON.stringify(message));
if (turn.limit) {
  print({
    type: "rate_limit_event",
    rate_limit_info: { status: "rejected", resetsAt: turn.limit },
  });
  print({
    type: "result",
    subtype: "success",
    is_error: true,
    result: "You've hit your session limit",
  });
  process.exit(1);
}
for (const [name, text] of Object.entries(turn.write ?? {})) {
  if (text === null) rmSync(name);
  else {
    mkdirSync(dirname(name), { recursive: true });
    // A picture comes as base64.
    writeFileSync(
      name,
      text.base64 ? Buffer.from(text.base64, "base64") : text,
    );
  }
}
if (turn.reset) execFileSync("git", ["reset", "-q", "--soft", turn.reset]);
for (const [message, files] of turn.commits ?? []) {
  execFileSync("git", ["add", "--", ...files]);
  execFileSync("git", ["commit", "-q", "-m", message]);
}
if (turn.credits)
  print({
    type: "rate_limit_event",
    rate_limit_info: { status: "allowed_warning", overageEnabled: true },
  });
// The real agent knows the hash of its own commit. A script writes {commit} instead.
const answer = JSON.stringify({ ...fine(), ...turn.answer })
  .replaceAll("{commit}", git("rev-parse", "HEAD"))
  // What the Docker test found out inside the container.
  .replaceAll("{probe}", process.env.PROBE ?? "");
print({
  type: "result",
  subtype: "success",
  is_error: false,
  result: "",
  duration_ms: 60_000,
  usage: {
    input_tokens: 100,
    output_tokens: 900,
    cache_read_input_tokens: 5e6,
  },
  structured_output: JSON.parse(answer),
});
