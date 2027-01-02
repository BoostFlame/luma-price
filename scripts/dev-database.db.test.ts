// @vitest-environment node
import { execFileSync } from "node:child_process";

import { describe, expect, it } from "vitest";

import { PASTED_SQL, toRecord } from "./dev-database.mjs";

// Database test: runs only when SUPABASE_DB_TESTS=1 (see connection.db.test.ts).
// It only reads.
describe.skipIf(process.env.SUPABASE_DB_TESTS !== "1")("dev database", () => {
  it("finds everything it looks for in a database with all the migrations", () => {
    const rows = execFileSync(
      "docker",
      [
        ...["exec", "-i", "supabase_db_luma-price"],
        ...["psql", "-U", "postgres", "-d", "postgres", "-qAt"],
        ...["-v", "ON_ERROR_STOP=1"],
      ],
      { input: PASTED_SQL, encoding: "utf8" },
    )
      .trim()
      .split("\n");

    expect(toRecord([], rows)).toEqual(rows.map((row) => row.split("|")[0]));
    expect(rows).toHaveLength(5);
  });
});
