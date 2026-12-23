#!/usr/bin/env node
// Stands in for `claude`. Does the next scripted turn from the JSON file named by FAKE_CLAUDE,
// in the current folder, and prints the same kind of messages as the real one.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const file = process.env.FAKE_CLAUDE;
const state = JSON.parse(readFileSync(file, "utf8"));
const prompt = readFileSync(0, "utf8");
const turn = state.turns.shift();
state.calls.push({ args: process.argv.slice(2), prompt });
writeFileSync(file, JSON.stringify(state));
const print = (message) => console.log(JSON.stringify(message));

if (!turn) {
  console.error("fake claude has no turn left");
  process.exit(1);
}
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
    writeFileSync(name, text);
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
print({
  type: "result",
  subtype: "success",
  is_error: false,
  result: "",
  structured_output: turn.answer,
});
