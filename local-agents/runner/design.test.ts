// @vitest-environment node
import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { claudeArgs } from "./claude.ts";
import { status } from "./commands.ts";
import {
  designs,
  plan,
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
const BRANCH = "feature/7-add-sum-helper";
const PAGE = "public/designs/7/index.html";
const ticket = () => w.store.ticket(7)!;
const labels = ["feature", "risk:low", "design"];
const did = (key: string) => w.store.eventResult(key);

describe("a ticket that needs a design", () => {
  beforeEach(async () => {
    w.addIssue(7, { labels });
    w.round(1, "designer", designs());
    await w.run();
    // Comments are posted at the start of a round.
    await w.run();
  });

  it("shows the design in a draft PR and waits, without a plan", async () => {
    expect(ticket().step, ticket().note).toBe("design_approval");
    expect(w.calls()).toEqual([]);
    const design = w.store.latestDesign(7)!;
    expect(await w.remote(BRANCH)).toBe(design.commit);
    expect(w.scans).toEqual([design.commit]);
    const [pr] = w.gh().prs;
    expect(pr).toMatchObject({ draft: true, head: BRANCH });
    expect(pr?.body).toContain("Part of #7");
    expect(pr?.body).not.toContain("Closes");
    expect(w.posts(7)).toHaveLength(1);
    expect(w.posts(7)[0]).toMatch(/^# Design v1[\s\S]*approve-design 7 1/);
    expect(status(w.store, true)).toContain("luma approve-design 7 1");
    expect(
      existsSync(path.join(w.home, "runs", design.run, "screens/01-first.png")),
    ).toBe(true);

    w.restart();
    await w.run();
    expect(ticket().step).toBe("design_approval");
    expect(w.allCalls()).toHaveLength(1);
  });

  it("goes on to the architect and all the way to merged once it is approved", async () => {
    const { commit } = w.store.latestDesign(7)!;
    const code = writesCode();
    code.write![PAGE] = null;
    code.commits![0]![1].push(PAGE);
    w.turns({ answer: plan() }, writesTests, code);
    w.command("approve-design", 7, { version: 1 });
    await w.run();
    expect(ticket().step, ticket().note).toBe("merged");
    // The plan and the code start from the approved design, in the same PR.
    expect(ticket().data.base).toBe(commit);
    expect(w.gh().prs).toHaveLength(1);
    expect(w.gh().prs[0]).toMatchObject({ merged: true });
    expect(w.gh().prs[0]?.body).toContain("Closes #7");
    expect(await w.remote("master:docs/designs/7/screens")).not.toBe("");
    expect(await w.remote("master:public/designs/7")).toBe("");
    expect(w.gh().issues[0]?.labels).toContainEqual({
      name: "design:approved",
    });
    expect(w.callsOf("designer")).toHaveLength(1);
  });

  it("makes a new version when asked, and takes approval only for the newest", async () => {
    w.round(
      2,
      "designer",
      designs("Second", { pr_title: null, pr_body: null }),
    );
    w.command("changes", 7, { text: "Make the button green" });
    await w.run();
    expect(w.callsOf("designer")[1]?.prompt).toContain("Make the button green");
    expect(ticket().step, ticket().note).toBe("design_approval");
    expect(w.gh().prs).toHaveLength(1);

    const old = w.command("approve-design", 7, { version: 1 });
    const plans = w.command("approve", 7, { version: 2 });
    await w.run();
    expect(did(old)).toContain("Not approved");
    expect(did(plans)).toContain("no plan waiting");
    expect(ticket().step).toBe("design_approval");

    w.turns({ answer: plan({}, "high") });
    const newest = w.command("approve-design", 7, { version: 2 });
    await w.run();
    expect(ticket().step).toBe("approval");
    expect(did(newest)).toContain("is approved");
    // Typed again by mistake, it can't approve the plan.
    const again = w.command("approve-design", 7, { version: 1 });
    await w.run();
    expect(did(again)).toContain("no design waiting");
    expect(ticket().step).toBe("approval");
  });

  it("numbers versions on when the ticket is started again", async () => {
    w.command("stop", 7);
    await w.run();
    w.changeGh((s) => w.label(s, 7, "ready"));
    w.round(2, "designer", designs("Second"));
    await w.run();
    expect(ticket().step, ticket().note).toBe("design_approval");
    expect(w.store.designs(7).map((d) => d.version)).toEqual([2, 1]);
  });
});

it.each(["design pushed", "design pr created", "answer saved"])(
  "carries on after a crash at: %s",
  async (point) => {
    w.addIssue(7, { labels });
    w.round(1, "designer", designs());
    const at = [
      "agent finished",
      "answer saved",
      "scan finished",
      "design pushed",
      "design pr created",
    ].indexOf(point);
    w.crashAt = at;
    await expect(w.run()).rejects.toThrow(point);
    w.crashAt = -1;
    w.restart();
    await w.run();
    expect(ticket().step, ticket().note).toBe("design_approval");
    expect(w.callsOf("designer")).toHaveLength(1);
    expect(w.gh().prs).toHaveLength(1);
    expect(w.store.designs(7)).toHaveLength(1);
  },
);

describe("a design that is already approved", () => {
  it("goes straight to the architect", async () => {
    w.addIssue(7, { labels: [...labels, "design:approved"] });
    w.changeGh((s) => w.label(s, 7, "design:approved"));
    w.turns({ answer: plan() }, writesTests, writesCode());
    await w.run();
    expect(ticket().step).toBe("merged");
    expect(w.callsOf("designer")).toEqual([]);
  });

  it("doesn't count when someone else added the label", async () => {
    w.addIssue(7, { labels: [...labels, "design:approved"] });
    w.changeGh((s) => w.label(s, 7, "design:approved", "helper[bot]"));
    w.round(1, "designer", designs());
    await w.run();
    expect(ticket().step).toBe("design_approval");
    expect(w.calls()).toEqual([]);
  });
});

describe("a design that can't be used", () => {
  const good = designs();
  const screen = "docs/designs/7/screens/01-first.png";
  const cases: [string, ReturnType<typeof designs>, string][] = [
    [
      "changes app code",
      {
        ...good,
        write: { ...good.write, "src/app.ts": "x\n" },
        commits: [["docs(#7): design", [PAGE, screen, "src/app.ts"]]],
      },
      "can't change these files: src/app.ts",
    ],
    ["leaves work uncommitted", { ...good, commits: [] }, "aren't committed"],
    [
      "has a screenshot that is no picture",
      { ...good, write: { ...good.write, [screen]: "<script>" } },
      "isn't a real PNG",
    ],
    [
      "names a screenshot elsewhere",
      designs("First", { screens: [{ name: "x", file: "README.md" }] }),
      "isn't a PNG in",
    ],
    [
      "wasn't looked at",
      designs("First", { screenshots_checked: 0 }),
      "Look at every one",
    ],
    [
      "can't be read",
      designs("First", { lowest_contrast: 1.4 }),
      "No text may be under 3:1",
    ],
  ];
  it.each(cases)("goes back when it %s", async (_, turn, why) => {
    w.addIssue(7, { labels });
    w.always({ designer: turn });
    await w.run();
    expect(w.callsOf("designer")).toHaveLength(3);
    expect(w.callsOf("designer")[1]?.prompt).toContain(why);
    expect(ticket().step).toBe("needs_owner");
    expect(await w.remote(BRANCH)).toBe("");
    expect(w.gh().prs).toEqual([]);

    // The project owner's words then go to the designer, not to the architect.
    w.always({ designer: designs() });
    w.command("changes", 7, { text: "Only the menu" });
    await w.run();
    expect(w.callsOf("designer")[3]?.prompt).toContain("Only the menu");
    expect(ticket().step, ticket().note).toBe("design_approval");
  });

  it("isn't pushed when it holds a secret", async () => {
    w.addIssue(7, { labels });
    w.always({ designer: designs() });
    w.reports["gitleaks.json"] = JSON.stringify([
      { File: PAGE, StartLine: 1, RuleID: "key" },
    ]);
    await w.run();
    expect(ticket().step).toBe("needs_owner");
    expect(await w.remote(BRANCH)).toBe("");
  });

  it("asks the project owner when the designer is blocked", async () => {
    w.addIssue(7, { labels });
    w.round(1, "designer", {
      answer: {
        ...designs().answer!,
        status: "blocked",
        blocked_reason: "Two rules contradict each other",
      },
    });
    await w.run();
    expect(ticket().step).toBe("needs_owner");
    expect(ticket().note).toContain("Two rules contradict");
  });
});

it("gives the designer a browser and files, but none of the project's commands", () => {
  const args = claudeArgs("designer", "{}");
  const allowed = args[args.indexOf("--allowedTools") + 1] ?? "";
  expect(allowed).toContain("mcp__playwright");
  expect(allowed).toContain("Write");
  expect(allowed).not.toMatch(/pnpm|git push/);
  expect(args).toContain("/opt/luma/browser-files.json");
  expect(claudeArgs("qa", "{}")).toContain("/opt/luma/browser.json");
});
