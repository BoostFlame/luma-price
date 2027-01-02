import { describe, expect, it } from "vitest";
import en from "./en.json";
import es from "./es.json";

type Tree = { [key: string]: string | Tree };

/** Flattens nested messages into dotted keys, e.g. "Home.title". */
function keysOf(tree: Tree, prefix = ""): string[] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "string" ? [path] : keysOf(value, path);
  });
}

describe("messages", () => {
  it("es and en define exactly the same keys", () => {
    expect(keysOf(en).sort()).toEqual(keysOf(es).sort());
  });

  it("has the Google sign-in texts in both languages", () => {
    expect(es.SignIn).toMatchObject({
      google: "Continuar con Google",
      googleOpening: "Abriendo Google…",
      googleHint: "Usa la cuenta de Google que agregó el administrador.",
      noAccessTitle: "Esta cuenta no tiene acceso",
      noAccess:
        "Pide al administrador de la tienda que agregue tu correo de Google, o elige otra cuenta.",
      unfinishedTitle: "No terminaste de entrar",
      unfinished: "Volviste de Google sin entrar. Intenta otra vez.",
      withPassword: "Entrar con correo y contraseña",
      orPassword: "o con tu contraseña",
      backToGoogle: "Volver a solo Google",
    });
    expect(en.SignIn).toMatchObject({
      google: "Continue with Google",
      googleOpening: "Opening Google…",
      googleHint: "Use the Google account the admin added.",
      noAccessTitle: "This account doesn't have access",
      noAccess:
        "Ask the store's admin to add your Google email, or choose another account.",
      unfinishedTitle: "You didn't finish signing in",
      unfinished: "You came back from Google without signing in. Try again.",
      withPassword: "Sign in with email and password",
      orPassword: "or with your password",
      backToGoogle: "Back to Google only",
    });
  });

  it("has the Users page texts in both languages", () => {
    // The page title is shared with the menu, under AdminPages.
    expect(es.AdminPages.usersTitle).toBe("Usuarios");
    expect(en.AdminPages.usersTitle).toBe("Users");
    expect((es as unknown as Tree).Users).toMatchObject({
      add: "Agregar persona",
      noEmail:
        "No enviamos ningún correo. Después de agregar a la persona, avísale que ya puede entrar.",
      duplicate: "Este correo ya está en la lista.",
      confirm:
        "<b>{email}</b> ya no podrá usar LumaPrice, aunque tenga la sesión abierta.",
      last: "No se puede cambiar su rol ni desactivar la cuenta. Primero haz administrador a otra persona.",
      offline: "Puedes ver la lista, pero no agregar ni cambiar personas.",
    });
    expect((en as unknown as Tree).Users).toMatchObject({
      add: "Add person",
      noEmail:
        "We don't send any email. After adding the person, tell them they can sign in.",
      duplicate: "This email is already on the list.",
      confirm:
        "<b>{email}</b> won't be able to use LumaPrice, even if they're signed in now.",
      last: "Their role can't change and the account can't be deactivated. Make another person an admin first.",
      offline: "You can see the list, but not add or change people.",
    });
  });

  it("has the product list texts in both languages", () => {
    expect((es as unknown as Tree).Catalog).toMatchObject({
      title: "Productos",
      categories: "Categorías",
      all: "Todas",
      product: "Producto",
      brand: "Marca",
      box: "Caja",
      boxOf: "Caja × {units}",
      unit: "Unidad",
      category: "Categoría",
      updated: "Actualizado",
      updatedOn: "Actualizado: {date}",
      columns: "Columnas",
      details: "Qué mostrar",
      changed: "con cambios",
      columnsHint: "Solo cambia lo que ves en este dispositivo.",
      always: "Siempre visible",
      boxPrice: "Precio por caja",
      unitPrice: "Precio por unidad",
      keepOne: "Tiene que quedar al menos un precio",
      onlyBox: "Solo por caja",
      onlyUnit: "Solo por unidad",
      reset: "Restablecer",
      done: "Listo",
      noneTitle: "Todavía no hay productos",
      noneAdmin: "Pronto podrás agregarlos desde aquí.",
      noneHelper: "Pide a un administrador que los agregue.",
      emptyTitle: "Esta categoría todavía no tiene productos",
      empty: "Elige otra categoría o vuelve a ver todos los productos.",
      both: "Prueba con otra marca u otra categoría, o quita los filtros.",
      clear: "Quitar filtros",
      findBrand: "Buscar marca",
      noBrands: "Esta categoría no tiene marcas",
    });
    expect((en as unknown as Tree).Catalog).toMatchObject({
      title: "Products",
      categories: "Categories",
      all: "All",
      product: "Product",
      brand: "Brand",
      box: "Box",
      boxOf: "Box × {units}",
      unit: "Unit",
      category: "Category",
      updated: "Updated",
      updatedOn: "Updated: {date}",
      columns: "Columns",
      details: "What to show",
      changed: "changed",
      columnsHint: "This only changes what you see on this device.",
      always: "Always visible",
      boxPrice: "Box price",
      unitPrice: "Unit price",
      keepOne: "At least one price has to stay",
      onlyBox: "Box only",
      onlyUnit: "Unit only",
      reset: "Reset",
      done: "Done",
      noneTitle: "There are no products yet",
      noneAdmin: "You'll be able to add them here soon.",
      noneHelper: "Ask an admin to add them.",
      emptyTitle: "This category has no products yet",
      empty: "Pick another category or go back to every product.",
      both: "Try another brand or category, or clear the filters.",
      clear: "Clear filters",
      findBrand: "Find a brand",
      noBrands: "This category has no brands",
    });
    // These carry values, so only their presence is checked here.
    for (const messages of [es, en] as unknown as Tree[]) {
      for (const key of [
        "count",
        "bothTitle",
        "clearBrand",
        "brandsIn",
        "noBrand",
      ]) {
        expect(messages.Catalog, key).toHaveProperty(key);
      }
    }
    expect((es as unknown as Tree).Product).toMatchObject({
      soon: "Pronto verás aquí todos los detalles de este producto.",
      back: "Volver",
    });
    expect((en as unknown as Tree).Product).toMatchObject({
      soon: "You'll see all of this product's details here soon.",
      back: "Back",
    });
  });

  it("has no empty strings", () => {
    for (const messages of [es, en] as Tree[]) {
      const flat = keysOf(messages);
      for (const key of flat) {
        const value = key
          .split(".")
          .reduce<string | Tree>(
            (node, part) => (node as Tree)[part],
            messages,
          );
        expect(value, key).not.toBe("");
      }
    }
  });
});
