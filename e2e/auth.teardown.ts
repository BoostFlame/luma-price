import { existsSync, readFileSync } from "node:fs";

import { test as teardown } from "@playwright/test";

import { deleteAccount, HELPER_ID } from "./support/accounts";

teardown("delete the shared Helper", async () => {
  if (existsSync(HELPER_ID)) {
    await deleteAccount(readFileSync(HELPER_ID, "utf8"));
  }
});
