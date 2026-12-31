import { existsSync, readFileSync } from "node:fs";

import { test as teardown } from "@playwright/test";

import { ADMIN_ID, deleteAccount, HELPER_ID } from "./support/accounts";

teardown("delete the shared Helper and Admin", async () => {
  for (const idFile of [HELPER_ID, ADMIN_ID]) {
    if (existsSync(idFile)) {
      await deleteAccount(readFileSync(idFile, "utf8"));
    }
  }
});
