import { mkdirSync, writeFileSync } from "node:fs";

import { test as setup } from "@playwright/test";

import {
  ADMIN_ID,
  ADMIN_STATE,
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

// One signed-in Admin, for the tests of what only an Admin sees.
setup("sign in an Admin", async ({ page }) => {
  const account = await createAccount({ role: "admin" });
  mkdirSync("e2e/.auth", { recursive: true });
  writeFileSync(ADMIN_ID, account.id);

  await visit(page, "/sign-in");
  await signInThroughPage(page, account.email);
  await expectHome(page);
  await page.context().storageState({ path: ADMIN_STATE });
});
