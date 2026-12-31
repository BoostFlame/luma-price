import { expect, test } from "@playwright/test";

import {
  admin,
  createAccount,
  deleteAccount,
  expectHome,
  setRole,
  signInThroughPage,
  visit,
} from "./support/accounts";

// The last active Admin (#115). This test deactivates every other Admin of the
// local database for a moment, so it must run on its own. It does that only
// once the account sheet is open, and always reactivates them.
test.use({ storageState: { cookies: [], origins: [] } });

const created: string[] = [];
const deactivated: string[] = [];

async function reactivateOthers() {
  if (!deactivated.length) return;
  const { error } = await admin()
    .from("profiles")
    .update({ active: true })
    .in("id", deactivated);
  if (error) throw error;
  deactivated.length = 0;
}

async function deactivateOtherAdmins(keep: string[]) {
  const { data, error } = await admin()
    .from("profiles")
    .select("id")
    .eq("role", "admin")
    .eq("active", true);
  if (error) throw error;
  const others = data.map((row) => row.id).filter((id) => !keep.includes(id));
  if (!others.length) return;
  deactivated.push(...others);
  const update = await admin()
    .from("profiles")
    .update({ active: false })
    .in("id", others);
  if (update.error) throw update.error;
}

test.afterAll(async () => {
  await reactivateOthers();
  while (created.length) await deleteAccount(created.pop()!);
});

test("on phone and desktop sizes, an Admin who became the last one with their account open is refused, then sees the locked account without role or deactivate controls", async ({
  page,
}) => {
  const first = await createAccount({ role: "admin" });
  created.push(first.id);
  const second = await createAccount({ role: "admin" });
  created.push(second.id);

  await visit(page, "/sign-in");
  await signInThroughPage(page, first.email);
  await expectHome(page);

  for (const viewport of [
    { width: 412, height: 839 },
    { width: 1280, height: 720 },
  ]) {
    await setRole(second.id, "admin");
    await page.setViewportSize(viewport);
    await visit(page, "/users");
    await page
      .getByTestId("admin-page")
      .getByRole("listitem")
      .filter({ hasText: first.email })
      .getByRole("button")
      .click();
    const sheet = page.getByRole("dialog", { name: "Cuenta", exact: true });
    const save = sheet.getByRole("button", { name: "Guardar rol" });
    const picker = sheet.getByRole("group", { name: "Rol" });
    await expect(save).toBeVisible();

    // Someone else's change, while this account is open.
    await deactivateOtherAdmins([first.id, second.id]);
    await setRole(second.id, "helper");

    await picker.getByText("Ayudante", { exact: true }).click();
    await save.click();

    await expect(sheet).toContainText("No se guardó el cambio");
    await expect(sheet).toContainText(
      "Otro administrador hizo un cambio al mismo tiempo",
    );
    await expect(sheet).toContainText("Es el único administrador activo");
    await expect(picker).toHaveCount(0);
    await expect(save).toHaveCount(0);
    await expect(
      sheet.getByRole("button", { name: "Desactivar cuenta" }),
    ).toHaveCount(0);

    const { data } = await admin()
      .from("profiles")
      .select("role, active")
      .eq("id", first.id)
      .single();
    expect(data).toEqual({ role: "admin", active: true });
    await reactivateOthers();
  }
});
