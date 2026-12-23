// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

import { Store } from "./store.ts";

it("opens the database of the runner's first half and keeps what it holds", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "luma-store-"));
  try {
    const old = new DatabaseSync(path.join(dir, "state.db"));
    old.exec(`
      create table runs (issue integer, seq integer, step text not null, status text not null, started_at text not null,
        finished_at text, outcome text, primary key (issue, seq));
      create table outbox (key text primary key, issue integer not null, body text not null, created_at text not null, sent_at text);
      insert into outbox values ('7:1:plan', 7, 'Plan v1', 'now', null);
    `);
    old.close();
    // The second time, there is nothing left to change.
    for (const time of [1, 2]) {
      const store = new Store(dir);
      expect(store.unsent()).toEqual([
        {
          key: "7:1:plan",
          issue: 7,
          body: "Plan v1",
          kind: "comment",
          extra: {},
        },
      ]);
      store.addTicket(
        7,
        `A ticket, time ${time}`,
        ["ready"],
        "2026-12-23T10:00:00Z",
      );
      const ticket = store.ticket(7)!;
      store.startRun(ticket, "security");
      store.finishRun(ticket, { fine: true }, "security");
      expect(store.finishedRun(ticket, "security")).toEqual({ fine: true });
      expect(store.finishedRun(ticket, "code-review")).toBeNull();
      store.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
