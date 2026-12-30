#!/usr/bin/env node
// Stands in for `gh`. Keeps GitHub's side in the JSON file named by FAKE_GITHUB. Branches and
// merges are real: they happen in the bare repository named by FAKE_ORIGIN.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const file = process.env.FAKE_GITHUB;
const state = JSON.parse(readFileSync(file, "utf8"));
const save = () => writeFileSync(file, JSON.stringify(state));
const [, path = "", ...rest] = process.argv.slice(2);
const fail = (message) => {
  console.error(message);
  process.exit(1);
};
if (state.down) fail("error connecting to api.github.com");
const method = rest.includes("--method")
  ? rest[rest.indexOf("--method") + 1]
  : "GET";
const input = rest.includes("--input")
  ? JSON.parse(readFileSync(0, "utf8"))
  : null;
const print = (value) =>
  console.log(JSON.stringify(rest.includes("--slurp") ? [value] : value));
const git = (...args) =>
  execFileSync(
    "git",
    [
      "--git-dir",
      process.env.FAKE_ORIGIN,
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t.invalid",
      ...args,
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  )
    .toString()
    .trim();
const owner = { login: "BoostFlame", type: "User" };
const comment = (extra) => ({
  id: state.nextId++,
  user: owner,
  created_at: "2026-12-23T12:00:00Z",
  body: input.body,
  ...extra,
});
const headOf = (pr) => git("rev-parse", `refs/heads/${pr.head}`);
const CHECKS = ["lint", "typecheck", "unit", "e2e", "build"];

function graphql({ query, variables: v }) {
  const thread = (id) =>
    state.reviewComments.find((c) => `thread-${c.id}` === id);
  if (query.includes("resolveReviewThread") && !query.includes("unresolve"))
    thread(v.id).resolved = true;
  else if (query.includes("unresolveReviewThread"))
    thread(v.id).resolved = false;
  else if (query.includes("markPullRequestReadyForReview"))
    state.prs.find((p) => `pr-${p.number}` === v.id).draft = false;
  else if (query.includes("convertPullRequestToDraft"))
    state.prs.find((p) => `pr-${p.number}` === v.id).draft = true;
  else if (query.includes("reviewThreads")) {
    const nodes = state.reviewComments
      .filter((c) => c.pr === v.number && !c.in_reply_to_id)
      .map((c) => ({
        id: `thread-${c.id}`,
        isResolved: !!c.resolved,
        comments: {
          nodes: [
            {
              databaseId: c.id,
              url: `https://github.example/pull/${c.pr}#discussion_r${c.id}`,
              body: c.body,
              author: { login: c.user.login },
            },
          ],
        },
      }));
    return print({
      data: {
        repository: {
          pullRequest: {
            reviewThreads: {
              nodes,
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        },
      },
    });
  } else fail(`fake gh doesn't know this query: ${query}`);
  state.actions.push(`${/(\w+)\(input/.exec(query)?.[1]}:${v.id}`);
  save();
  print({ data: {} });
}

/** The five checks as GitHub reports them, in the way named by state.ci. */
function checkRuns(sha) {
  const pr = state.prs.find((p) => headOf(p) === sha);
  const run = (name, i, more) => ({
    id: 1000 + i,
    name,
    status: "completed",
    conclusion: "success",
    app: { slug: "github-actions" },
    ...more,
  });
  const skipped = CHECKS.map((name, i) =>
    run(name, i, { conclusion: "skipped" }),
  );
  if (!pr || pr.draft) return skipped;
  const kinds = {
    pass: {},
    refused: { conclusion: "failure" },
    failed: { conclusion: "failure" },
    unclear: { conclusion: "failure" },
    pending: { status: "in_progress", conclusion: null },
  };
  const real = CHECKS.map((name, i) =>
    run(
      name,
      10 + i,
      state.ci === "failed" && name !== "e2e" ? {} : kinds[state.ci],
    ),
  );
  return state.ci === "skipped"
    ? skipped
    : [
        ...skipped,
        ...real,
        run("Vercel", 50, { app: { slug: "vercel" }, conclusion: "failure" }),
      ];
}

const isBehind = (sha) => {
  try {
    git("merge-base", "--is-ancestor", "master", sha);
    return false;
  } catch {
    return true;
  }
};
/** Refuses a merge the way the "Protect Master" ruleset does on the real repository. */
function brokenRule(number, sha) {
  if (state.rules !== "enforced") return null;
  const says = (why) =>
    `Repository rule violations found\n\n${why}\n\n (HTTP 405)`;
  if (isBehind(sha)) return says("The head branch is not up to date");
  const runs = checkRuns(sha).filter((r) => r.conclusion !== "skipped");
  if (
    !CHECKS.every(
      (name) => runs.find((r) => r.name === name)?.conclusion === "success",
    )
  )
    return says("5 of 5 required status checks have not succeeded");
  if (
    state.reviewComments.some(
      (c) => c.pr === number && !c.in_reply_to_id && !c.resolved,
    )
  )
    return says("A conversation must be resolved before merging");
  return null;
}

function pulls(number, part, id) {
  const pr = state.prs.find((p) => p.number === number);
  if (!pr) fail("HTTP 404");
  if (part === "comments" && id && method === "POST") {
    state.reviewComments.push(
      comment({ pr: number, in_reply_to_id: Number(id) }),
    );
    save();
    return print({});
  }
  if (part === "comments" && method === "POST") {
    if (input.line === 999) fail("gh: Validation Failed (HTTP 422)");
    state.reviewComments.push(
      comment({
        pr: number,
        path: input.path,
        line: input.line ?? null,
        subject_type: input.subject_type ?? "line",
        commit_id: input.commit_id,
      }),
    );
    save();
    return print({});
  }
  if (part === "comments")
    return print(state.reviewComments.filter((c) => c.pr === number));
  if (part === "merge") {
    if (input.sha !== headOf(pr))
      fail("gh: Head branch was modified. (HTTP 409)");
    if (pr.draft) fail("gh: Pull Request is still a draft (HTTP 405)");
    state.actions.push(`merge:${input.sha}`);
    if (state.masterMovesAtMerge) {
      state.masterMovesAtMerge = false;
      const next = ["commit-tree", "master^{tree}", "-p", "master", "-m", "x"];
      git("update-ref", "refs/heads/master", git(...next));
    }
    const broken = state.refuseMerge ?? brokenRule(number, input.sha);
    save();
    if (broken) fail(`gh: ${broken}`);
    const tree = git("merge-tree", "--write-tree", "master", input.sha).split(
      "\n",
    )[0];
    git(
      "update-ref",
      "refs/heads/master",
      git(
        "commit-tree",
        tree,
        "-p",
        "master",
        "-p",
        input.sha,
        "-m",
        `Merge pull request #${number}`,
      ),
    );
    Object.assign(pr, { merged: true, state: "closed" });
    state.merges.push({ number, sha: input.sha });
    save();
    return print({ merged: true });
  }
  if (method === "PATCH") {
    Object.assign(pr, input);
    save();
  }
  print({
    number,
    node_id: `pr-${number}`,
    state: pr.state,
    merged: !!pr.merged,
    draft: pr.draft,
    mergeable: state.mergeable,
    html_url: pr.html_url,
    user: pr.user,
    head: { sha: headOf(pr), repo: { full_name: pr.repo } },
  });
}

const issue = /\/issues\/(\d+)(\/\w+)?/.exec(path);
const pull = /\/pulls\/(\d+)(?:\/(\w+)(?:\/(\d+)\/replies)?)?/.exec(path);
if (path === "graphql") graphql(input);
else if (path === "user") print(owner);
else if (path.includes("/rules/branches/master")) {
  if (state.rules === "private")
    fail(
      "gh: Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)",
    );
  const strict = {
    strict_required_status_checks_policy: true,
    required_status_checks: CHECKS.map((context) => ({
      context,
      integration_id: 15368,
    })),
  };
  print(
    state.rules === "none"
      ? []
      : [
          { type: "deletion" },
          { type: "non_fast_forward" },
          {
            type: "pull_request",
            parameters: { required_review_thread_resolution: true },
          },
          { type: "required_status_checks", parameters: strict },
        ],
  );
} else if (path.includes("/labels?"))
  print(state.labels.map((name) => ({ name })));
else if (path.includes("/check-runs?"))
  print({ check_runs: checkRuns(/commits\/(\w+)/.exec(path)[1]) });
else if (path.includes("/annotations"))
  print(
    ["refused", "unclear"].includes(state.ci)
      ? [
          {
            message:
              state.ci === "refused"
                ? "The job was not started because recent account payments have failed or your spending limit needs to be increased."
                : "Something else",
          },
        ]
      : [],
  );
else if (path.includes("/actions/jobs/"))
  print(
    state.ci === "failed"
      ? { steps: [{}, {}], runner_id: 5 }
      : { steps: [], runner_id: 0 },
  );
else if (pull) pulls(Number(pull[1]), pull[2], pull[3]);
else if (path.endsWith("/pulls") && method === "POST") {
  const number = 100 + state.prs.length + 1;
  state.prs.push({
    ...input,
    number,
    state: "open",
    user: owner,
    repo: "BoostFlame/luma-price",
    html_url: `https://github.example/pull/${number}`,
  });
  save();
  print(state.prs.at(-1));
} else if (path.includes("/pulls?"))
  print(
    state.prs
      .filter((p) => p.state === "open" && path.endsWith(`:${p.head}`))
      .map((p) => ({ ...p, head: { repo: { full_name: p.repo } } })),
  );
else if (path.endsWith("/issues") && method === "POST") {
  const number = 200 + state.issues.length;
  state.issues.push({
    number,
    state: "open",
    title: input.title,
    body: input.body,
    user: owner,
    labels: input.labels.map((name) => ({ name })),
  });
  save();
  print({ number });
} else if (path.includes("/issues?"))
  print(
    state.issues.filter(
      (i) =>
        path.includes("state=all") ||
        (i.state === "open" && i.labels.some((l) => l.name === "ready")),
    ),
  );
else if (issue?.[2] === "/events")
  print(state.events.filter((e) => e.issue === Number(issue[1])));
else if (issue?.[2] === "/labels" && method === "POST") {
  const { labels } = state.issues.find((i) => i.number === Number(issue[1]));
  for (const name of input.labels)
    if (!labels.some((l) => l.name === name)) {
      labels.push({ name });
      state.events.push({
        id: state.nextId++,
        issue: Number(issue[1]),
        event: "labeled",
        label: { name },
        created_at: "2026-12-23T12:00:00Z",
        actor: owner,
      });
    }
  save();
  print(labels);
} else if (issue?.[2] === "/comments" && method === "POST") {
  state.comments.push(comment({ issue: Number(issue[1]) }));
  save();
  print({});
} else if (issue?.[2] === "/comments")
  print(state.comments.filter((c) => c.issue === Number(issue[1])));
else if (issue) print(state.issues.find((i) => i.number === Number(issue[1])));
else fail(`fake gh doesn't know: ${process.argv.slice(2).join(" ")}`);
