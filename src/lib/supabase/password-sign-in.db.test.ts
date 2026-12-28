// @vitest-environment node
import { describe, expect, it } from "vitest";

import { passwordSignIn } from "./password-sign-in";

// Database test: runs only when SUPABASE_DB_TESTS=1 (see connection.db.test.ts).
// The local login service keeps email sign-in on, for the browser tests.
const runDbTests = process.env.SUPABASE_DB_TESTS === "1";

describe.skipIf(!runDbTests)("password sign-in setting", () => {
  it("reads on from the local login service", async () => {
    expect(await passwordSignIn()).toBe("on");
  });
});
