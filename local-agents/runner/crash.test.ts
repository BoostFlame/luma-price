// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  Crash,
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

describe("a restart", () => {
  it("ends the same after a crash at any point, with nothing posted twice", async () => {
    w.addIssue(7);
    w.turns({ answer: plan() }, writesTests, writesCode());
    await w.run();
    await w.run();
    const points = w.points;
    const posts = w.posts(7).length;
    expect(new Set(points)).toEqual(
      new Set([
        "agent finished",
        "answer saved",
        "posted",
        "checks finished",
        "pushed",
        "pr created",
      ]),
    );

    const crashAt = async (index: number, point: string) => {
      const other = new World();
      try {
        other.addIssue(7);
        const turns = [{ answer: plan() }, writesTests, writesCode()];
        // A crash before the answer is saved costs one repeated run, never more.
        if (point === "agent finished") {
          const agent = points
            .slice(0, index)
            .filter((p) => p === "agent finished").length;
          turns.splice(agent, 0, turns[agent]!);
        }
        other.turns(...turns);
        other.crashAt = index;
        await expect(other.run(), point).rejects.toThrow(Crash);
        other.restart();
        await other.run();
        await other.run();
        expect(other.store.ticket(7)?.step, `after a crash at ${point}`).toBe(
          "pr_open",
        );
        expect(other.posts(7), point).toHaveLength(posts);
        expect(new Set(other.posts(7)).size, point).toBe(posts);
        expect(other.gh().prs, point).toHaveLength(1);
        expect(other.calls(), point).toHaveLength(turns.length);
      } finally {
        other.remove();
      }
    };
    // A few at a time: each one is a whole small world with its own processes.
    const left = [...points.entries()];
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let next = left.shift(); next; next = left.shift())
          await crashAt(...next);
      }),
    );
  });
});
