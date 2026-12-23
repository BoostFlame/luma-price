import { mkdirSync, writeFileSync } from "node:fs";

import { test as setup } from "@playwright/test";

import {
  createAccount,
  expectHome,
  HELPER_ID,
  HELPER_STATE,
  signInThroughPage,
  visit,
} from "./support/accounts";

// One signed-in Helper whose session the other tests share.
setup("sign in a Helper", async ({ page }) => {
  const account = await createAccount();
  mkdirSync("e2e/.auth", { recursive: true });
  writeFileSync(HELPER_ID, account.id);

  await visit(page, "/sign-in");
  await signInThroughPage(page, account.email);
  await expectHome(page);
  await page.context().storageState({ path: HELPER_STATE });
});
