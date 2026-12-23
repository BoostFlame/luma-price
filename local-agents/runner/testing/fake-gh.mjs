#!/usr/bin/env node
// Stands in for `gh`. Keeps GitHub's side in the JSON file named by FAKE_GITHUB.
import { readFileSync, writeFileSync } from "node:fs";

const file = process.env.FAKE_GITHUB;
const state = JSON.parse(readFileSync(file, "utf8"));
const save = () => writeFileSync(file, JSON.stringify(state));
const [, path = "", ...rest] = process.argv.slice(2);
if (state.down) {
  console.error("error connecting to api.github.com");
  process.exit(1);
}
const posting = rest.includes("POST");
const input = posting ? JSON.parse(readFileSync(0, "utf8")) : null;
const print = (value) =>
  console.log(JSON.stringify(rest.includes("--slurp") ? [value] : value));
const owner = { login: "BoostFlame", type: "User" };
const issue = /\/issues\/(\d+)(\/\w+)?/.exec(path);

if (path === "user") print(owner);
else if (path.includes("/issues?"))
  print(
    state.issues.filter(
      (i) => i.state === "open" && i.labels.some((l) => l.name === "ready"),
    ),
  );
else if (issue?.[2] === "/events")
  print(state.events.filter((e) => e.issue === Number(issue[1])));
else if (issue?.[2] === "/comments" && posting) {
  state.comments.push({
    id: state.nextId++,
    issue: Number(issue[1]),
    user: owner,
    created_at: "2026-12-23T12:00:00Z",
    body: input.body,
  });
  save();
  print({});
} else if (issue?.[2] === "/comments")
  print(state.comments.filter((c) => c.issue === Number(issue[1])));
else if (issue) print(state.issues.find((i) => i.number === Number(issue[1])));
else if (path.includes("/pulls") && posting) {
  state.prs.push({
    ...input,
    html_url: `https://github.example/pull/${state.prs.length + 1}`,
  });
  save();
  print(state.prs.at(-1));
} else if (path.includes("/pulls?"))
  print(state.prs.filter((p) => path.endsWith(`:${p.head}`)));
else {
  console.error(`fake gh doesn't know: ${process.argv.slice(2).join(" ")}`);
  process.exit(1);
}
