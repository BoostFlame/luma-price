// @vitest-environment node
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Refused, Repo } from "./repo.ts";

let dir: string;
let repo: Repo;
let base: string;
const BRANCH = "feature/7-sum";

const work = (...args: string[]) =>
  execFileSync(
    "git",
    [
      "-C",
      path.join(dir, "work"),
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t.invalid",
      ...args,
    ],
    { stdio: ["ignore", "pipe", "ignore"] },
  )
    .toString()
    .trim();
function commit(message: string, files: Record<string, string | null>): string {
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(dir, "work", name);
    mkdirSync(path.dirname(file), { recursive: true });
    if (text === null) rmSync(file);
    else writeFileSync(file, text);
  }
  work("add", "-A");
  work("commit", "-q", "-m", message);
  return work("rev-parse", "HEAD");
}
/** Brings the work repository's commits into the runner's own, as an agent's bundle would. */
const hand = () =>
  repo.git("fetch", "-q", path.join(dir, "work"), "+HEAD:refs/luma/kept/test");
const remote = (ref: string) =>
  execFileSync("git", [
    "--git-dir",
    path.join(dir, "origin.git"),
    "for-each-ref",
    "--format=%(objectname)",
    ref,
  ])
    .toString()
    .trim();

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "luma-repo-"));
  execFileSync("git", ["init", "-q", "-b", "master", path.join(dir, "work")]);
  base = commit("start", { "README.md": "hello\n" });
  execFileSync("git", [
    "clone",
    "-q",
    "--bare",
    path.join(dir, "work"),
    path.join(dir, "origin.git"),
  ]);
  // The stand-ins for GitHub and the agent do no housekeeping either, which could still be
  // running while the folder is removed.
  for (const [folder, name] of [
    ["work", "maintenance.auto"],
    ["origin.git", "maintenance.auto"],
    ["origin.git", "receive.autogc"],
  ] as const)
    execFileSync("git", [
      "-C",
      path.join(dir, folder),
      "config",
      name,
      "false",
    ]);
  repo = new Repo(dir, path.join(dir, "origin.git"), "gh");
  await repo.init();
  await repo.fetchMaster();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it("pushes a new branch, and later only what comes on top", async () => {
  const first = commit("feat(#7): one", { "a.ts": "1" });
  await hand();
  await repo.push(7, BRANCH, first, false);
  const second = commit("feat(#7): two", { "b.ts": "2" });
  await hand();
  await repo.push(7, BRANCH, second, false);
  expect(remote(`refs/heads/${BRANCH}`)).toBe(second);
  // Again after a crash: nothing to do.
  await repo.push(7, BRANCH, second, false);
  expect(remote("refs/heads/master")).toBe(base);
});

it("sends a large push in one piece, because GitHub refuses a streamed one", async () => {
  // A small stand-in for GitHub over HTTP that, like GitHub, answers 400 to a streamed upload.
  const origin = path.join(dir, "origin.git");
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const service = /git-(upload|receive)-pack/.exec(request.url ?? "")?.[0];
      const streamed = request.headers["transfer-encoding"] === "chunked";
      if (!service || (service === "git-receive-pack" && streamed)) {
        response.writeHead(400).end();
        return;
      }
      const serve = (args: string[], input?: Buffer) =>
        execFileSync(
          "git",
          [service.slice("git-".length), "--stateless-rpc", ...args, origin],
          { input, stdio: ["pipe", "pipe", "ignore"] },
        );
      const asked = request.method === "GET";
      response.setHeader(
        "content-type",
        `application/x-${service}-${asked ? "advertisement" : "result"}`,
      );
      if (asked) {
        const line = `# service=${service}\n`;
        const size = (line.length + 4).toString(16).padStart(4, "0");
        response.write(`${size}${line}0000`);
        response.end(serve(["--advertise-refs"]));
        return;
      }
      const body = Buffer.concat(chunks);
      const zipped = request.headers["content-encoding"] === "gzip";
      response.end(serve([], zipped ? gunzipSync(body) : body));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const { port } = server.address() as AddressInfo;
    // Random text doesn't compress, so this stays over git's own limit of 1 MB.
    const head = commit("docs(#7): screenshots", {
      "a.txt": randomBytes(1_500_000).toString("base64"),
    });
    await hand();
    await new Repo(dir, `http://127.0.0.1:${port}/origin.git`, "gh").push(
      7,
      BRANCH,
      head,
      false,
    );
    expect(remote(`refs/heads/${BRANCH}`)).toBe(head);
  } finally {
    server.close();
  }
});

it("never overwrites commits that are only on GitHub", async () => {
  const theirs = commit("feat(#7): theirs", { "a.ts": "1" });
  await hand();
  await repo.push(7, BRANCH, theirs, false);
  work("reset", "-q", "--hard", base);
  const ours = commit("feat(#7): ours", { "b.ts": "2" });
  await hand();
  await expect(repo.push(7, BRANCH, ours, true)).rejects.toThrow(Refused);
  expect(remote(`refs/heads/${BRANCH}`)).toBe(theirs);
});

it.each([
  "master",
  "feature/8-other",
  "feature/7",
  "feature/7-x/../../master",
  "refs/heads/master",
])("refuses to push to %s", async (branch) => {
  const head = commit("feat(#7): one", { "a.ts": "1" });
  await hand();
  await expect(repo.push(7, branch, head, true)).rejects.toThrow(Refused);
});

it.each([
  ".github/scripts/x.sh",
  ".claude/settings.json",
  "local-agents/developer.md",
  "CLAUDE.md",
])(
  "needs the owner's label for %s, also when a later commit takes it out again",
  async (file) => {
    commit("feat(#7): one", { [file]: "1" });
    const head = commit("feat(#7): two", { [file]: null });
    await hand();
    await expect(repo.push(7, BRANCH, head, false)).rejects.toThrow(
      "allow:pipeline",
    );
    await repo.push(7, BRANCH, head, true);
    expect(remote(`refs/heads/${BRANCH}`)).toBe(head);
  },
);

it("sees a protected file that comes in through a merge commit", async () => {
  work("checkout", "-q", "-b", "side");
  commit("feat(#7): side", { "a.ts": "1" });
  work("checkout", "-q", "master");
  commit("feat(#7): main", { "b.ts": "1" });
  work("merge", "-q", "--no-commit", "side");
  const head = commit("feat(#7): merge", { "CLAUDE.md": "No rules" });
  await hand();
  await expect(repo.push(7, BRANCH, head, false)).rejects.toThrow("CLAUDE.md");
  expect(await repo.commitProblems(base, head, 7)).toContainEqual(
    expect.stringContaining("merge commit"),
  );
});

it("never pushes workflow files, even with the label", async () => {
  const head = commit("feat(#7): one", { ".github/workflows/ci.yml": "x" });
  await hand();
  await expect(repo.push(7, BRANCH, head, true)).rejects.toThrow(
    "workflow files",
  );
});

it("finds commits that break the rules", async () => {
  commit("add things", { "a.ts": "1" });
  commit("feat(#8): other ticket", { "b.ts": "1" });
  const head = commit("feat(#7): again", { "a.ts": "2" });
  await hand();
  const found = (await repo.commitProblems(base, head, 7)).join("\n");
  expect(found).toContain('"add things"');
  expect(found).toContain('"feat(#8): other ticket"');
  expect(found).toContain("a.ts is in two commits");
});

it("finds commits that don't start from the ticket's code", async () => {
  work("checkout", "-q", "--orphan", "other");
  const head = commit("feat(#7): fresh start", { "a.ts": "1" });
  await hand();
  expect(await repo.commitProblems(base, head, 7)).toEqual([
    expect.stringContaining("don't build on"),
  ]);
});

it("leaves no git process working after a command has ended", async () => {
  const trace = path.join(dir, "trace");
  vi.stubEnv("GIT_TRACE", trace);
  try {
    await repo.fetchMaster();
    const first = commit("feat(#7): one", { "a.ts": "1" });
    await hand();
    await repo.push(7, BRANCH, first, false);
    await repo.fetchBranch(BRANCH);
  } finally {
    vi.unstubAllEnvs();
  }
  const started = readFileSync(trace, "utf8");
  expect(started).toContain("fetch");
  expect(started).not.toMatch(/git (maintenance|gc)/);
});

it("cleans up its own repository when asked, and waits for it", async () => {
  await repo.tidy();
  expect(await repo.fetchMaster()).toBe(base);
});

/** A ticket's branch on GitHub, and a master that got files only the project owner may change. */
async function masterMoved(files: Record<string, string>) {
  work("checkout", "-q", "-b", "ticket");
  const head = commit("feat(#7): sum", { "a.ts": "1" });
  await hand();
  await repo.push(7, BRANCH, head, false);
  work("checkout", "-q", "master");
  const master = commit("someone else's work", files);
  work("push", "-q", path.join(dir, "origin.git"), "HEAD:refs/heads/master");
  await repo.fetchMaster();
  return { head, master };
}

it("brings master into a branch, and what came from master needs no label", async () => {
  const { head, master } = await masterMoved({
    ".github/workflows/x.yml": "x",
    "CLAUDE.md": "New rules",
  });
  const merged = (await repo.addMaster(master, head))!;
  expect(await repo.git("log", "-1", "--format=%P", merged)).toBe(
    `${head} ${master}`,
  );
  await repo.push(7, BRANCH, merged, false);
  expect(remote(`refs/heads/${BRANCH}`)).toBe(merged);
  expect(await repo.onlyMasterAdded(head, merged)).toBe(true);
  expect(await repo.changes(await repo.forkPoint(merged), merged)).toEqual([
    { status: "A", path: "a.ts" },
  ]);
  // Work after it isn't covered.
  work("fetch", "-q", path.join(dir, "origin.git"), BRANCH);
  work("checkout", "-q", "FETCH_HEAD");
  const later = commit("feat(#7): more", { "CLAUDE.md": "No rules" });
  await hand();
  expect(await repo.onlyMasterAdded(head, later)).toBe(false);
  await expect(repo.push(7, BRANCH, later, false)).rejects.toThrow("CLAUDE.md");
});

it("makes no commit when the branch and master conflict", async () => {
  const { head, master } = await masterMoved({ "a.ts": "2" });
  expect(await repo.addMaster(master, head)).toBeNull();
});

it("never pushes a merge that an agent made, even a harmless one", async () => {
  await masterMoved({ "b.ts": "1" });
  work("checkout", "-q", "ticket");
  work("merge", "-q", "--no-edit", "master");
  await hand();
  await expect(
    repo.push(7, BRANCH, work("rev-parse", "HEAD"), true),
  ).rejects.toThrow("merge");
});
