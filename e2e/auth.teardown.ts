import { existsSync, readFileSync } from "node:fs";

import { test as teardown } from "@playwright/test";

import { ADMIN_ID, deleteAccount, HELPER_ID } from "./support/accounts";
import { removeFill } from "./support/catalog";

teardown("delete the shared Helper and Admin", async () => {
  await removeFill();
  for (const idFile of [HELPER_ID, ADMIN_ID]) {
    if (existsSync(idFile)) {
      await deleteAccount(readFileSync(idFile, "utf8"));
    }
  }
});
