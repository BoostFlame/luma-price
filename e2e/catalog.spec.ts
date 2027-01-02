import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  ADMIN_STATE,
  expectNoSidewaysScroll,
  expectTitle,
  openAccountMenu,
  visit,
} from "./support/accounts";
import {
  addCategory,
  addProducts,
  removeCategory,
  unique,
} from "./support/catalog";

// The product list on the home page (#135). Other tests add their own
// categories at the same time, so checks on the sample data look only at the
// sample names (supabase/seed.sql), and each test adds and removes its own.

// A to Z, ignoring capitals and accents.
const SAMPLE = [
  "Aceite Fino Clásico 900 ml",
  "Agua mineral Viscachani 2 L",
  "Azúcar extrafina Guabirá 1 kg",
  "Café Copacabana Tradicional 500 g",
  "Cebolla roja 1 kg",
  "Cerveza Paceña Pilsener lata 440 ml",
  "Chocolate amargo intenso Para Ti 100 g",
  "Coca-Cola 2 L",
  "Galletas Suprem Crackers La Suprema 220 g",
  "Galletas Trigueñas con salvado La Suprema 1 kg, contiene 4 paquetes de 250 g cada uno",
  "Harina de trigo Famosa 1 kg",
  "Huevos marrones grandes Sofía 30 unidades",
  "Jabón Ola limón 220 g",
  "Lavandina Bristar 3,8 L",
  "Lavavajillas Bristar limón 1050 ml",
  "Leche fresca natural PIL 946 ml",
  "Mantequilla con sal PIL 200 g",
  "Néctar de durazno Pura Vida 2 L",
  "Pañales Huggies Natural Care XXG, 2 paquetes de 38 unidades",
  "Papa holandesa 1 kg",
  "Papel higiénico Nacional Selecto 12 rollos",
  "Queso criollo San Germán 500 g",
  "Té con canela Windsor 20 sobres",
  "Wafer sabor chocolate Mabel's 107 g",
  "Yogurt de durazno Delizia 2 L",
];
const DRINKS = [
  "Agua mineral Viscachani 2 L",
  "Cerveza Paceña Pilsener lata 440 ml",
  "Coca-Cola 2 L",
  "Néctar de durazno Pura Vida 2 L",
];
const PIL_DAIRY = [
  "Leche fresca natural PIL 946 ml",
  "Mantequilla con sal PIL 200 g",
];
const SAMPLE_CATEGORIES = [
  ["Abarrotes", 8],
  ["Bebidas", 4],
  ["Cuidado personal", 2],
  ["Galletas y dulces", 4],
  ["Lácteos", 4],
  ["Limpieza", 3],
] as const;
const COCA_COLA_ID = "aaaaaaaa-0000-4000-8000-000000000001";

const added: string[] = [];

test.afterEach(async () => {
  while (added.length) await removeCategory(added.pop()!);
});

async function category(name: string) {
  const made = await addCategory(name);
  added.push(made.id);
  return made;
}

// One entry per product: a row on a phone, a table row on a wide screen.
const entries = (page: Page) =>
  page.getByTestId("product").filter({ visible: true });

const entry = (page: Page, name: string) =>
  entries(page).filter({ has: page.getByText(name, { exact: true }) });

const shownNames = (page: Page) =>
  page.getByTestId("product-name").filter({ visible: true }).allTextContents();

const expectSampleShown = (page: Page, names: string[]) =>
  expect
    .poll(async () =>
      (await shownNames(page)).filter((name) => SAMPLE.includes(name)),
    )
    .toEqual(names);

const expectShown = (page: Page, names: string[]) =>
  expect.poll(() => shownNames(page)).toEqual(names);

const chips = (page: Page) => page.getByRole("group", { name: "Categorías" });

/** A chip by its label, whatever its count. */
const chip = (page: Page, name: string, count: number | string = "\\d+") =>
  chips(page).getByRole("button", {
    name: new RegExp(`^${name}\\s*${count}$`),
  });

const pressed = (locator: Locator) =>
  expect(locator).toHaveAttribute("aria-pressed", "true");

const brandButton = (page: Page) =>
  page.getByRole("button", { name: /^Marca(:|$)/ });

async function openBrands(page: Page) {
  await brandButton(page).click();
  const panel = page.getByRole("dialog", { name: "Marca" });
  await expect(panel).toBeVisible();
  return panel;
}

const brandOption = (panel: Locator, name: string, count: number | string) =>
  panel.getByRole("button", { name: new RegExp(`^${name}\\s*${count}$`) });

async function pickBrand(page: Page, name: string) {
  const panel = await openBrands(page);
  await brandOption(panel, name, "\\d+").click();
  await expect(panel).toBeHidden();
}

async function openColumns(page: Page) {
  await page.getByRole("button", { name: /^(Columnas|Qué mostrar)/ }).click();
  const panel = page.getByRole("dialog", {
    name: /^(Columnas|Qué mostrar)$/,
  });
  await expect(panel).toBeVisible();
  return panel;
}

test("home lists the sample products A to Z with name, brand and each price with its caption", async ({
  page,
}) => {
  await visit(page, "/");

  await expectSampleShown(page, SAMPLE);

  const cola = entry(page, "Coca-Cola 2 L");
  for (const text of [
    "Coca-Cola",
    "Bs 72,00",
    "Caja × 6",
    "Bs 13,00",
    "Unidad",
  ]) {
    await expect(cola).toContainText(text);
  }
  const sugar = entry(page, "Azúcar extrafina Guabirá 1 kg");
  await expect(sugar).toContainText("Guabirá");
  await expect(sugar).toContainText("Bs 8,00");
  await expect(sugar).toContainText("Unidad");
  await expect(sugar).not.toContainText("Caja");
  const oil = entry(page, "Aceite Fino Clásico 900 ml");
  await expect(oil).toContainText("Bs 264,00");
  await expect(oil).toContainText("Caja × 12");
  await expect(oil).not.toContainText("Unidad");
});

test("a Helper sees the product list and no button or link to add, edit or delete", async ({
  page,
}) => {
  await visit(page, "/");

  await expect(entry(page, "Coca-Cola 2 L")).toBeVisible();

  const main = page.locator("main");
  // At the start of the name, so a product's own name can't match.
  const change = /^(agregar|añadir|editar|eliminar|borrar|nuevo)/i;
  await expect(main.getByRole("button", { name: change })).toHaveCount(0);
  await expect(main.getByRole("link", { name: change })).toHaveCount(0);
});

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("a signed-out person who opens a product address is sent to sign in", async ({
    page,
  }) => {
    await page.goto(`/products/${COCA_COLA_ID}`);

    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByText("Coca-Cola 2 L")).toHaveCount(0);
  });
});

test("category chips show Todas first, then the categories A to Z with counts, at least 44 px high, with the picked one marked", async ({
  page,
}) => {
  await visit(page, "/");

  const buttons = chips(page).getByRole("button");
  await expect(buttons.first()).toHaveText(/^Todas\s*\d+$/);
  await pressed(buttons.first());

  for (const [name, count] of SAMPLE_CATEGORIES) {
    await expect(chip(page, name, count)).toBeVisible();
  }
  const sampleOnly: string[] = SAMPLE_CATEGORIES.map(([name]) => name);
  const labels = (await buttons.allTextContents()).map((text) =>
    text.replace(/\s*\d+$/, ""),
  );
  expect(labels.filter((label) => sampleOnly.includes(label))).toEqual(
    sampleOnly,
  );

  for (const button of await buttons.all()) {
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }

  await chip(page, "Bebidas").click();
  await pressed(chip(page, "Bebidas"));
  await expect(buttons.first()).toHaveAttribute("aria-pressed", "false");
});

// AC-3.3a.
test("at 360 px the chips scroll sideways and the picked chip moves into view, and at 768 px they wrap onto more lines", async ({
  page,
}) => {
  // "Zz" sorts last, so this chip starts far off to the right.
  const name = `Zz fila ${unique()}`;
  await category(name);
  await page.setViewportSize({ width: 360, height: 800 });
  await visit(page, "/");

  const row = chips(page);
  const last = chip(page, name);
  await expect(last).toBeAttached();
  await expect(last).not.toBeInViewport({ ratio: 1 });
  expect(
    await row.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeGreaterThan(0);
  await expectNoSidewaysScroll(page);

  // A dispatched click doesn't scroll by itself, so only the app can.
  await last.dispatchEvent("click");
  await pressed(last);
  await expect(last).toBeInViewport({ ratio: 1 });

  await page.setViewportSize({ width: 768, height: 1024 });
  await expect
    .poll(async () => {
      const tops = await row
        .getByRole("button")
        .evaluateAll((all) =>
          all.map((el) => Math.round(el.getBoundingClientRect().top)),
        );
      return new Set(tops).size;
    })
    .toBeGreaterThan(1);
  expect(
    await row.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
  await expectNoSidewaysScroll(page);
});

test("picking Bebidas shows only its products A to Z, and Todas shows every product again", async ({
  page,
}) => {
  await visit(page, "/");

  await chip(page, "Bebidas").click();
  await expectShown(page, DRINKS);

  await chip(page, "Todas").click();
  await expectSampleShown(page, SAMPLE);
});

test("coming back from a product with Volver or the browser's back keeps the category, the brand and the scroll position", async ({
  page,
}) => {
  const id = unique();
  const own = await category(`Vuelta ${id}`);
  const brand = `E2E${id}`;
  const names = Array.from(
    { length: 24 },
    (_, i) => `Producto ${id} ${String(i + 1).padStart(2, "0")}`,
  );
  await addProducts(own.id, [
    ...names.map((name) => ({ name, brand, unitPriceCents: 500 })),
    // Another brand in the same category, which the filter leaves out.
    { name: `Otro ${id}`, brand: `Otra${id}`, unitPriceCents: 500 },
  ]);
  await visit(page, "/");
  await chip(page, own.name).click();
  await pickBrand(page, brand);
  await expectShown(page, names);

  const back = [
    () => page.getByRole("button", { name: "Volver", exact: true }).click(),
    () => page.goBack(),
  ];
  for (const goBack of back) {
    const link = entry(page, names[13]).getByRole("link");
    await link.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const saved = await page.evaluate(() => window.scrollY);
    expect(saved).toBeGreaterThan(200);

    await link.click();
    await expect(page).toHaveURL(/\/products\//);
    await expectTitle(page, names[13]);
    await goBack();

    await expect(page).toHaveURL(/\/$/);
    await expectShown(page, names);
    await pressed(chip(page, own.name));
    await expect(brandButton(page)).toHaveText(`Marca: ${brand}`);
    await page.waitForLoadState("networkidle");
    await expect
      .poll(async () =>
        Math.abs((await page.evaluate(() => window.scrollY)) - saved),
      )
      .toBeLessThanOrEqual(2);
  }
});

test.describe("as an Admin", () => {
  test.use({ storageState: ADMIN_STATE });

  test("an Admin's filters stay after visiting Usuarios, and a reload starts with all products", async ({
    page,
  }) => {
    await visit(page, "/");
    await chip(page, "Bebidas").click();
    await pickBrand(page, "Paceña");
    await expectShown(page, ["Cerveza Paceña Pilsener lata 440 ml"]);

    const link = (name: string) =>
      page
        .getByRole("navigation", { name: "Navegación" })
        .filter({ visible: true })
        .getByRole("link", { name, exact: true });
    await link("Usuarios").click();
    await expectTitle(page, "Usuarios");
    await link("Inicio").click();

    await expectShown(page, ["Cerveza Paceña Pilsener lata 440 ml"]);
    await pressed(chip(page, "Bebidas"));
    await expect(brandButton(page)).toHaveText("Marca: Paceña");

    await page.reload();
    await page.waitForLoadState("networkidle");

    await pressed(chip(page, "Todas"));
    await expect(brandButton(page)).toHaveText("Marca");
    await expectSampleShown(page, SAMPLE);
  });
});

test("an empty category shows 0 and its message, and the Todas button in the message shows every product", async ({
  page,
}) => {
  const own = await category(`Vacía ${unique()}`);
  await visit(page, "/");

  await chip(page, own.name, 0).click();

  const message = page.getByText("Esta categoría todavía no tiene productos");
  await expect(message).toBeVisible();
  await expect(entries(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Todas", exact: true }).click();

  await expect(message).toBeHidden();
  await pressed(chip(page, "Todas"));
  await expectSampleShown(page, SAMPLE);
});

test("long names and brands wrap, prices stay on one line and nothing scrolls sideways at 360, 768, 1280 and 1920 px", async ({
  page,
}) => {
  const id = unique();
  const own = await category(`Largos ${id}`);
  const name = `Aceite vegetal comestible para uso de restaurantes y pensiones, bidón grande con tapa de seguridad ${id}`;
  const brand =
    "Industrias Alimenticias y Distribuidora Familiar del Oriente Boliviano";
  await addProducts(own.id, [
    {
      name,
      brand,
      boxPriceCents: 9999999,
      unitPriceCents: 1250000,
      unitsPerBox: 144,
    },
  ]);
  await page.setViewportSize({ width: 360, height: 800 });
  await visit(page, "/");
  await chip(page, own.name).click();

  /** How many lines an element's text takes. */
  const lines = (locator: Locator) =>
    locator.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set(
        Array.from(range.getClientRects(), (rect) => Math.round(rect.top)),
      ).size;
    });

  for (const width of [360, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const product = entry(page, name);
    await expect(product, `${width} px`).toBeVisible();
    await expect(product).toContainText(brand);
    await expectNoSidewaysScroll(page);
    for (const price of [/99\.999,99/, /12\.500,00/]) {
      expect(await lines(product.getByText(price)), `${width} px`).toBe(1);
    }
    if (width === 360) {
      expect(
        await lines(product.getByText(name, { exact: true })),
      ).toBeGreaterThan(1);
      expect(await lines(product.getByText(brand))).toBeGreaterThan(1);
    }
  }
});

test("Lácteos and PIL together show only PIL dairy products, the chip counts follow the brand, and the clear button removes it", async ({
  page,
}) => {
  await visit(page, "/");

  await chip(page, "Lácteos").click();
  await pickBrand(page, "PIL");

  await expectShown(page, PIL_DAIRY);
  await expect(brandButton(page)).toHaveText("Marca: PIL");
  await expect(chip(page, "Lácteos", 2)).toBeVisible();
  await expect(chip(page, "Bebidas", 0)).toBeVisible();
  await expect(chip(page, "Todas", 2)).toBeVisible();

  await page.getByRole("button", { name: "Quitar la marca PIL" }).click();

  await expect(brandButton(page)).toHaveText("Marca");
  await pressed(chip(page, "Lácteos", 4));
  await expect(chip(page, "Bebidas", 4)).toBeVisible();
  await expect(entries(page)).toHaveCount(4);
});

test("the brand list finds a brand by typing without accents, lists only the picked category's brands, and says when none matches", async ({
  page,
}) => {
  await visit(page, "/");

  let panel = await openBrands(page);
  const search = panel.getByLabel("Buscar marca");
  await expect(brandOption(panel, "Todas", "\\d+")).toBeVisible();

  await search.fill("guabira");
  await expect(brandOption(panel, "Guabirá", 1)).toBeVisible();
  await expect(brandOption(panel, "PIL", "\\d+")).toHaveCount(0);
  await expect(brandOption(panel, "Todas", "\\d+")).toHaveCount(0);

  await search.fill("zzqx");
  await expect(panel).toContainText("Ninguna marca coincide con “zzqx”");

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await chip(page, "Lácteos").click();
  panel = await openBrands(page);

  await expect(panel).toContainText("Solo marcas de Lácteos");
  await expect(brandOption(panel, "Todas", 4)).toBeVisible();
  await expect(brandOption(panel, "Delizia", 1)).toBeVisible();
  await expect(brandOption(panel, "PIL", 2)).toBeVisible();
  await expect(brandOption(panel, "San Germán", 1)).toBeVisible();
  await expect(brandOption(panel, "Paceña", "\\d+")).toHaveCount(0);
});

test("when nothing matches both filters, the message names them and Quitar filtros shows every product", async ({
  page,
}) => {
  await visit(page, "/");

  await pickBrand(page, "PIL");
  await chip(page, "Bebidas").click();

  const message = page.getByText("No hay productos de PIL en Bebidas");
  await expect(message).toBeVisible();
  await expect(entries(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Quitar filtros" }).click();

  await expect(message).toBeHidden();
  await pressed(chip(page, "Todas"));
  await expect(brandButton(page)).toHaveText("Marca");
  await expectSampleShown(page, SAMPLE);
});

test("showing Categoría and hiding the box price changes the list, stays after a reload, and Restablecer brings back the usual columns", async ({
  page,
}) => {
  await visit(page, "/");
  const cola = entry(page, "Coca-Cola 2 L");
  const oil = entry(page, "Aceite Fino Clásico 900 ml");
  await expect(cola).toContainText("Caja × 6");
  await expect(cola).not.toContainText("Bebidas");

  let panel = await openColumns(page);
  await panel.getByRole("switch", { name: "Categoría" }).click();
  await panel.getByRole("switch", { name: /^Precio por caja/ }).click();
  const unit = panel.getByRole("switch", { name: /^Precio por unidad/ });
  await expect(unit).toHaveAttribute("aria-disabled", "true");
  await expect(panel).toContainText("Tiene que quedar al menos un precio");
  await panel.getByRole("button", { name: "Listo" }).click();

  const expectChanged = async () => {
    await expect(cola).toContainText("Bebidas");
    await expect(cola).not.toContainText("Caja × 6");
    await expect(cola).toContainText("Bs 13,00");
    await expect(oil).toContainText("Solo por caja");
  };
  await expectChanged();

  await page.reload();
  await page.waitForLoadState("networkidle");
  await expectChanged();

  panel = await openColumns(page);
  await panel.getByRole("button", { name: "Restablecer" }).click();
  await panel.getByRole("button", { name: "Listo" }).click();

  await expect(cola).toContainText("Caja × 6");
  await expect(cola).not.toContainText("Bebidas");
  await expect(oil).toContainText("Bs 264,00");
});

test("the temporary product page shows the name, the coming soon note and Back in Spanish and English, and Back opens the list when the page was opened directly", async ({
  page,
}) => {
  const languages = [
    {
      prefix: "",
      soon: "Pronto verás aquí todos los detalles de este producto.",
      back: "Volver",
      home: "/",
    },
    {
      prefix: "/en",
      soon: "You'll see all of this product's details here soon.",
      back: "Back",
      home: "/en",
    },
  ];
  for (const { prefix, soon, back, home } of languages) {
    await visit(page, `${prefix}/products/${COCA_COLA_ID}`);

    await expectTitle(page, "Coca-Cola 2 L");
    await expect(page.getByText(soon)).toBeVisible();

    await page.getByRole("button", { name: back, exact: true }).click();

    await expect(page).toHaveURL(home);
    await expect(entry(page, "Coca-Cola 2 L")).toBeVisible();
  }
});

test("Back after switching to English on a product opens the list in English", async ({
  page,
}) => {
  await visit(page, "/");
  await entry(page, "Coca-Cola 2 L").getByRole("link").click();
  await expectTitle(page, "Coca-Cola 2 L");

  const menu = await openAccountMenu(page);
  await menu.getByText("English", { exact: true }).click();
  await expect(page).toHaveURL(/\/en\/products\//);
  // The menu opens again in the new language; close it to reach the page.
  const account = page.getByRole("dialog", { name: "My account" });
  await expect(account.getByRole("radio", { name: "English" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(account).toBeHidden();

  await page.getByRole("button", { name: "Back", exact: true }).click();

  await expect(page).toHaveURL(/\/en$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(entry(page, "Coca-Cola 2 L")).toBeVisible();
});
