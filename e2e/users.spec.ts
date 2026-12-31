import { randomUUID } from "node:crypto";

import {
  expect,
  test,
  type Browser,
  type Locator,
  type Page,
} from "@playwright/test";

import {
  accountEmail,
  ADMIN_ID,
  ADMIN_STATE,
  admin,
  createAccount,
  deleteAccountByEmail,
  expectHome,
  expectNoSidewaysScroll,
  readProfileByEmail,
  setActive,
  setPassword,
  setRole,
  signInThroughPage,
  visit,
} from "./support/accounts";

// The Users page (#115). Other tests' accounts are on the list too, so every
// test finds its own people by email, and deletes them afterwards. Only a
// test's own accounts are ever demoted, deactivated or signed out.
test.use({ storageState: ADMIN_STATE });

const emails: string[] = [];

test.afterEach(async () => {
  while (emails.length) await deleteAccountByEmail(emails.pop()!);
});

async function account(options?: Parameters<typeof createAccount>[0]) {
  const made = await createAccount(options);
  emails.push(made.email);
  return made;
}

/** An email the test will add through the page. */
function newEmail() {
  const email = `e2e-${randomUUID()}@example.com`;
  emails.push(email);
  return email;
}

/** A browser of its own, signed in to an account. */
async function signedIn(browser: Browser, email: string) {
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await visit(page, "/sign-in");
  await signInThroughPage(page, email);
  await expectHome(page);
  return { context, page };
}

const row = (page: Page, email: string) =>
  page
    .getByTestId("admin-page")
    .getByRole("listitem")
    .filter({ hasText: email });

const dialog = (page: Page, name: string) =>
  page.getByRole("dialog", { name, exact: true });

const button = (scope: Page | Locator, name: string) =>
  scope.getByRole("button", { name, exact: true });

async function openPerson(page: Page, email: string) {
  await row(page, email).getByRole("button").click();
  const sheet = dialog(page, "Cuenta");
  await expect(sheet).toContainText(email);
  return sheet;
}

const pickRole = (sheet: Locator, name: string) =>
  sheet
    .getByRole("group", { name: "Rol" })
    .getByText(name, { exact: true })
    .click();

async function openAddForm(page: Page) {
  await button(page, "Agregar persona").click();
  const form = dialog(page, "Agregar persona");
  await expect(form).toBeVisible();
  return form;
}

const usersLink = (page: Page) =>
  page
    .getByRole("navigation", { name: "Navegación" })
    .getByRole("link", { name: "Usuarios", exact: true });

async function countProfiles(email: string) {
  const { count, error } = await admin()
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .ilike("email", email);
  if (error) throw error;
  return count;
}

// AC-1
test("an Admin sees each person's name, email, role and status, and only the email of someone without a name", async ({
  page,
}) => {
  const unnamed = await account();
  await visit(page, "/users");
  await expect(row(page, unnamed.email)).toBeVisible();
  // Only the avatar's letter, the email, the role and the status.
  await expect(row(page, unnamed.email)).toHaveText(
    new RegExp(`^\\s*E?\\s*${unnamed.email}\\s*Ayudante\\s*Activo\\s*$`),
  );

  const named = await account({ role: "admin", fullName: "Carlos Mamani" });
  const off = await account({ active: false, fullName: "Ana Flores" });
  await page.reload();

  await expect(row(page, named.email)).toHaveText(
    new RegExp(`Carlos Mamani\\s*${named.email}\\s*Administrador\\s*Activo`),
  );
  await expect(row(page, off.email)).toHaveText(
    new RegExp(`Ana Flores\\s*${off.email}\\s*Ayudante\\s*Desactivado`),
  );
  await expect(row(page, await accountEmail(ADMIN_ID))).toContainText("(Tú)");
});

// AC-2
test("an Admin adds a Helper and an Admin, is told to tell them to sign in, and each new account signs in with its role", async ({
  page,
  browser,
}) => {
  const helper = newEmail();
  const boss = newEmail();
  await visit(page, "/users");

  const added = dialog(page, "Persona agregada");
  let form = await openAddForm(page);
  await expect(form.getByRole("radio", { name: "Ayudante" })).toBeChecked();
  await expect(form).toContainText(
    "No enviamos ningún correo. Después de agregar a la persona, avísale que ya puede entrar.",
  );
  await form.getByLabel("Correo de Google").fill(helper);
  await button(form, "Agregar").click();
  await expect(added).toContainText(`${helper} ya puede entrar como Ayudante.`);
  await expect(added).toContainText("Avísale tú: no enviamos ningún correo");

  await button(added, "Agregar a otra persona").click();
  form = dialog(page, "Agregar persona");
  await form.getByLabel("Correo de Google").fill(boss);
  await pickRole(form, "Administrador");
  await button(form, "Agregar").click();
  await expect(added).toContainText(
    `${boss} ya puede entrar como Administrador.`,
  );
  await button(added, "Listo").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await expect(row(page, helper)).toContainText("Ayudante");
  await expect(row(page, boss)).toContainText("Administrador");

  for (const { email, links } of [
    { email: helper, links: 0 },
    { email: boss, links: 1 },
  ]) {
    const profile = await readProfileByEmail(email);
    expect(profile?.active).toBe(true);
    // The test gives it a password: Google can't be used here.
    await setPassword(profile!.id);
    const person = await signedIn(browser, email);
    await person.page.waitForLoadState("networkidle");
    await expect(usersLink(person.page)).toHaveCount(links);
    await person.context.close();
  }
});

// AC-3
test("an invalid email, a repeated email in capital letters and a deactivated person's email each show why, add nothing, and a repeated one links to the account", async ({
  page,
}) => {
  const active = await account();
  const off = await account({ active: false });
  await visit(page, "/users");

  const form = await openAddForm(page);
  const email = form.getByLabel("Correo de Google");
  const send = button(form, "Agregar");

  await email.fill("julia.rojas@");
  await send.click();
  await expect(form).toContainText(
    "Escribe un correo válido, como nombre@tienda.bo.",
  );
  expect(await countProfiles("julia.rojas@")).toBe(0);

  await email.fill(active.email.toUpperCase());
  await pickRole(form, "Administrador");
  await send.click();
  await expect(form).toContainText("Este correo ya está en la lista.");
  await expect(button(form, "Ver esta cuenta")).toBeVisible();
  expect(await countProfiles(active.email)).toBe(1);
  expect((await readProfileByEmail(active.email))?.role).toBe("helper");

  await email.fill(off.email);
  await send.click();
  await expect(form).toContainText(
    "Este correo ya está en la lista, pero desactivado.",
  );
  expect(await countProfiles(off.email)).toBe(1);
  expect((await readProfileByEmail(off.email))?.active).toBe(false);

  await button(form, "Ver esta cuenta").click();
  await expect(dialog(page, "Cuenta")).toContainText(off.email);
});

// AC-4
test("after an Admin makes a Helper an Admin, that person's next page load shows the Usuarios link", async ({
  page,
  browser,
}) => {
  const helper = await account();
  const person = await signedIn(browser, helper.email);
  await person.page.waitForLoadState("networkidle");
  await expect(usersLink(person.page)).toHaveCount(0);

  await visit(page, "/users");
  const sheet = await openPerson(page, helper.email);
  await pickRole(sheet, "Administrador");
  await button(sheet, "Guardar rol").click();
  await expect(page.getByText("Rol guardado", { exact: true })).toBeVisible();
  await expect(row(page, helper.email)).toContainText("Administrador");

  await person.page.reload();
  await expect(usersLink(person.page)).toBeVisible();
  await person.context.close();
});

// AC-5
test("deactivating asks first, ends the person's open session on their next page, and reactivating lets them sign in again", async ({
  page,
  browser,
}) => {
  const helper = await account();
  const person = await signedIn(browser, helper.email);
  await visit(page, "/users");

  const confirm = dialog(page, "¿Desactivar esta cuenta?");
  await button(
    await openPerson(page, helper.email),
    "Desactivar cuenta",
  ).click();
  await expect(confirm).toContainText(
    `${helper.email} ya no podrá usar LumaPrice, aunque tenga la sesión abierta.`,
  );
  await button(confirm, "Cancelar").click();
  await expect(dialog(page, "Cuenta")).toBeVisible();
  expect((await readProfileByEmail(helper.email))?.active).toBe(true);

  await button(dialog(page, "Cuenta"), "Desactivar cuenta").click();
  await button(confirm, "Sí, desactivar").click();
  await expect(
    page.getByText("Cuenta desactivada", { exact: true }),
  ).toBeVisible();
  await expect(row(page, helper.email)).toContainText("Desactivado");

  await person.page.goto("/");
  await expect(person.page).toHaveURL(/\/sign-in\?reason=deactivated$/);

  await button(
    await openPerson(page, helper.email),
    "Reactivar cuenta",
  ).click();
  await expect(
    page.getByText("Cuenta reactivada", { exact: true }),
  ).toBeVisible();
  await expect(row(page, helper.email)).toContainText("Activo");

  await visit(person.page, "/sign-in");
  await signInThroughPage(person.page, helper.email);
  await expectHome(person.page);
  await person.context.close();
});

// AC-5, from design v2
test("an Admin is warned about their own account, lands on admins only after becoming a Helper, and on sign in after deactivating it", async ({
  browser,
}) => {
  const stepsDown = await account({ role: "admin" });
  let person = await signedIn(browser, stepsDown.email);
  await visit(person.page, "/users");
  let sheet = await openPerson(person.page, stepsDown.email);
  await pickRole(sheet, "Ayudante");
  await expect(sheet).toContainText("Es tu propia cuenta");
  await expect(sheet).toContainText(
    "Si pasas a Ayudante, ya no podrás abrir Usuarios ni Ajustes.",
  );
  await button(sheet, "Guardar rol").click();
  await expect(person.page).toHaveURL(/\/admins-only$/);
  expect((await readProfileByEmail(stepsDown.email))?.role).toBe("helper");
  await person.context.close();

  const leaves = await account({ role: "admin" });
  person = await signedIn(browser, leaves.email);
  await visit(person.page, "/users");
  sheet = await openPerson(person.page, leaves.email);
  await button(sheet, "Desactivar cuenta").click();
  const confirm = dialog(person.page, "¿Desactivar esta cuenta?");
  await expect(confirm).toContainText(
    "Es tu propia cuenta. Saldrás de LumaPrice ahora mismo",
  );
  await button(confirm, "Sí, desactivar").click();
  await expect(person.page).toHaveURL(/\/sign-in\?reason=deactivated$/);
  expect((await readProfileByEmail(leaves.email))?.active).toBe(false);
  await person.context.close();
});

// AC-7 role test
test("someone made a Helper while the page was open is refused when they add, change a role or deactivate, and nothing changes", async ({
  browser,
}) => {
  const me = await account({ role: "admin" });
  const target = await account();
  const julia = newEmail();
  const { context, page } = await signedIn(browser, me.email);
  const refused = async () => {
    await expect(page).toHaveURL(/\/admins-only$/);
    await expect(
      page.getByRole("link", { name: "Usuarios", exact: true }),
    ).toHaveCount(0);
  };

  await visit(page, "/users");
  const form = await openAddForm(page);
  await form.getByLabel("Correo de Google").fill(julia);
  await setRole(me.id, "helper");
  await button(form, "Agregar").click();
  await refused();
  expect(await readProfileByEmail(julia)).toBeNull();

  await setRole(me.id, "admin");
  await visit(page, "/users");
  const sheet = await openPerson(page, target.email);
  await pickRole(sheet, "Administrador");
  await setRole(me.id, "helper");
  await button(sheet, "Guardar rol").click();
  await refused();
  expect((await readProfileByEmail(target.email))?.role).toBe("helper");

  await setRole(me.id, "admin");
  await visit(page, "/users");
  await button(
    await openPerson(page, target.email),
    "Desactivar cuenta",
  ).click();
  await setRole(me.id, "helper");
  await button(
    dialog(page, "¿Desactivar esta cuenta?"),
    "Sí, desactivar",
  ).click();
  await refused();
  expect((await readProfileByEmail(target.email))?.active).toBe(true);
  await context.close();
});

// #129: saving after being deactivated or signed out.

/** Each save on Users: fills it in, and says how to send it and what stays. */
const saves: {
  name: string;
  /** Whether the person it is about starts active. */
  active: boolean;
  prepare: (
    page: Page,
    email: string,
  ) => Promise<{ send: Locator; unchanged: () => Promise<void> }>;
}[] = [
  {
    name: "add",
    active: true,
    async prepare(page) {
      const email = newEmail();
      const form = await openAddForm(page);
      await form.getByLabel("Correo de Google").fill(email);
      return {
        send: button(form, "Agregar"),
        unchanged: async () =>
          expect(await readProfileByEmail(email)).toBeNull(),
      };
    },
  },
  {
    name: "change a role",
    active: true,
    async prepare(page, email) {
      const sheet = await openPerson(page, email);
      await pickRole(sheet, "Administrador");
      return {
        send: button(sheet, "Guardar rol"),
        unchanged: async () =>
          expect((await readProfileByEmail(email))?.role).toBe("helper"),
      };
    },
  },
  {
    name: "deactivate",
    active: true,
    async prepare(page, email) {
      const sheet = await openPerson(page, email);
      await button(sheet, "Desactivar cuenta").click();
      const confirm = dialog(page, "¿Desactivar esta cuenta?");
      return {
        send: button(confirm, "Sí, desactivar"),
        unchanged: async () =>
          expect((await readProfileByEmail(email))?.active).toBe(true),
      };
    },
  },
  {
    name: "reactivate",
    active: false,
    async prepare(page, email) {
      const sheet = await openPerson(page, email);
      return {
        send: button(sheet, "Reactivar cuenta"),
        unchanged: async () =>
          expect((await readProfileByEmail(email))?.active).toBe(false),
      };
    },
  },
];

/** The list, the Admin menu and any open sheet are gone. */
async function expectUsersGone(page: Page) {
  await expect(page.getByTestId("admin-page")).toBeHidden();
  await expect(
    page.getByRole("link", { name: "Usuarios", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

// #129 AC-1 and AC-3
test("an Admin deactivated while Users was open is taken to sign in, told why, and saves nothing when they add, change a role, deactivate or reactivate", async ({
  browser,
}) => {
  const me = await account({ role: "admin" });

  for (const { name, active, prepare } of saves) {
    await test.step(name, async () => {
      const target = await account({ active });
      await setActive(me.id, true);
      const { context, page } = await signedIn(browser, me.email);
      await visit(page, "/users");
      const { send, unchanged } = await prepare(page, target.email);

      await setActive(me.id, false);
      await send.click();

      const toldWhy = async () => {
        await expect(page).toHaveURL(/\/sign-in\?reason=deactivated$/);
        await expect(page.getByText("Cerramos tu sesión")).toBeVisible();
        await expect(
          page.getByText("Tu cuenta está desactivada"),
        ).toBeVisible();
        await expectUsersGone(page);
      };
      await toldWhy();
      await page.reload();
      await toldWhy();
      await unchanged();
      await context.close();
    });
  }
});

// #129 AC-2 and AC-3
test("an Admin whose session ended while Users was open is taken to sign in and saves nothing when they add, change a role, deactivate or reactivate", async ({
  browser,
}) => {
  const me = await account({ role: "admin" });

  for (const { name, active, prepare } of saves) {
    await test.step(name, async () => {
      const target = await account({ active });
      const { context, page } = await signedIn(browser, me.email);
      await visit(page, "/users");
      const { send, unchanged } = await prepare(page, target.email);

      await context.clearCookies();
      await send.click();

      await expect(page).toHaveURL(/\/sign-in\?next=%2Fusers$/);
      await expect(page.getByText("Entra para continuar")).toBeVisible();
      await expectUsersGone(page);
      await unchanged();
      await context.close();
    });
  }
});

// #129 AC-5
test("in English, a deactivated and a signed-out Admin who save on Users get sign in in English", async ({
  browser,
}) => {
  const me = await account({ role: "admin" });
  const losses: {
    lose: (page: Page) => Promise<void>;
    address: RegExp;
    message: string;
  }[] = [
    {
      lose: () => setActive(me.id, false),
      address: /\/en\/sign-in\?reason=deactivated$/,
      message: "We signed you out",
    },
    {
      lose: (page) => page.context().clearCookies(),
      address: /\/en\/sign-in\?next=%2Fusers$/,
      message: "Sign in to continue",
    },
  ];

  for (const { lose, address, message } of losses) {
    await setActive(me.id, true);
    const { context, page } = await signedIn(browser, me.email);
    const email = newEmail();
    await visit(page, "/en/users");
    await button(page, "Add person").click();
    const form = dialog(page, "Add person");
    await form.getByLabel("Google email").fill(email);

    await lose(page);
    await button(form, "Add").click();

    await expect(page).toHaveURL(address);
    await expect(page.getByText(message)).toBeVisible();
    expect(await readProfileByEmail(email)).toBeNull();
    await context.close();
  }
});

/** Every button, link, field and choice inside can be tapped with a finger. */
async function expectBigControls(scope: Locator) {
  const controls = scope.locator("button, a, input");
  expect(await controls.count()).toBeGreaterThan(0);
  for (const control of await controls.all()) {
    const { height, label } = await control.evaluate((element) => {
      const input = element as HTMLInputElement;
      // A radio is tapped through its label.
      const height =
        input.type === "radio"
          ? (input.labels?.[0]?.offsetHeight ?? 0)
          : input.offsetHeight;
      return { height, label: element.outerHTML.slice(0, 120) };
    });
    expect(height, label).toBeGreaterThanOrEqual(44);
  }
}

async function expectFits(page: Page, scope: Locator) {
  await expectNoSidewaysScroll(page);
  expect(
    await scope.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
  await expectBigControls(scope);
}

// AC-8
test("at 360 px, in Spanish and English, the list, add form, account and confirm step don't scroll sideways with a long name and email, and every control is at least 44 px high", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await visit(page, "/users");
  await expect(button(page, "Agregar persona")).toBeVisible();
  const long = await account({
    fullName: "María Fernanda Choquehuanca Gutiérrez de la Santísima Trinidad",
  });
  expect(long.email.length).toBeGreaterThan(40);

  for (const text of [
    {
      path: "/users",
      add: "Agregar persona",
      email: "Correo de Google",
      close: "Cerrar",
      account: "Cuenta",
      deactivate: "Desactivar cuenta",
      confirm: "¿Desactivar esta cuenta?",
    },
    {
      path: "/en/users",
      add: "Add person",
      email: "Google email",
      close: "Close",
      account: "Account",
      deactivate: "Deactivate account",
      confirm: "Deactivate this account?",
    },
  ]) {
    await visit(page, text.path);
    await expect(row(page, long.email)).toBeVisible();
    await expectFits(page, page.getByTestId("admin-page"));

    await button(page, text.add).click();
    const form = dialog(page, text.add);
    await form.getByLabel(text.email).fill(long.email);
    await expectFits(page, form);
    await button(form, text.close).click();

    await row(page, long.email).getByRole("button").click();
    const sheet = dialog(page, text.account);
    await expect(sheet).toContainText(long.email);
    await expectFits(page, sheet);

    await button(sheet, text.deactivate).click();
    const confirm = dialog(page, text.confirm);
    await expect(confirm).toContainText(long.email);
    await expectFits(page, confirm);
    await button(confirm, text.close).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
});

// Design v2: offline is read-only.
test("offline, the list stays without add or open buttons, and a form that was already open can't be sent", async ({
  page,
  context,
}) => {
  const helper = await account();
  const julia = newEmail();
  await visit(page, "/users");
  await expect(row(page, helper.email)).toBeVisible();
  const notice = page.getByText(
    "Puedes ver la lista, pero no agregar ni cambiar personas.",
  );

  await context.setOffline(true);
  await expect(notice).toBeVisible();
  await expect(
    page.getByText(
      "Algunas páginas no se abrirán hasta que vuelva el internet.",
    ),
  ).toHaveCount(0);
  await expect(row(page, helper.email)).toBeVisible();
  await expect(row(page, helper.email).getByRole("button")).toHaveCount(0);
  await expect(button(page, "Agregar persona")).toHaveCount(0);

  await context.setOffline(false);
  await expect(notice).toHaveCount(0);
  const form = await openAddForm(page);
  // The forced click below doesn't wait for the sheet to finish sliding up.
  await form.evaluate((sheet) =>
    Promise.all(sheet.getAnimations().map((animation) => animation.finished)),
  );
  const email = form.getByLabel("Correo de Google");
  await email.fill(julia);

  await context.setOffline(true);
  await expect(form).toContainText("Necesitas internet para guardar cambios.");
  await expect(button(form, "Agregar")).toBeDisabled();
  await button(form, "Agregar").click({ force: true });
  await email.press("Enter");
  await expect(email).toHaveValue(julia);

  await context.setOffline(false);
  await expect(form).not.toContainText("No pudimos agregar a la persona");
  expect(await readProfileByEmail(julia)).toBeNull();
});
