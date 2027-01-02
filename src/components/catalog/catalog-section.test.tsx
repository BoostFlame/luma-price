import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

import { CatalogSection } from "./catalog-section";

const requireAccount = vi.fn();
const readCatalog = vi.fn();

vi.mock("@/lib/auth/account", () => ({
  requireAccount: (locale: string) => requireAccount(locale),
}));
vi.mock("@/lib/catalog/read-catalog", () => ({
  readCatalog: () => readCatalog(),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: () => null,
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
}));

const LOCALES = [
  {
    locale: "es",
    messages: es,
    title: "Todavía no hay productos",
    admin: "Pronto podrás agregarlos desde aquí.",
    helper: "Pide a un administrador que los agregue.",
    chips: "Categorías",
    all: /^Todas/,
  },
  {
    locale: "en",
    messages: en,
    title: "There are no products yet",
    admin: "You'll be able to add them here soon.",
    helper: "Ask an admin to add them.",
    chips: "Categories",
    all: /^All/,
  },
] as const;

beforeEach(() => {
  vi.resetAllMocks();
  // jsdom has no matchMedia. A phone, as far as the list can tell.
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  readCatalog.mockResolvedValue({
    products: [],
    categories: [{ id: "c-bebidas", name: "Bebidas" }],
    currency: "BOB",
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CatalogSection", () => {
  it("with no products, an Admin reads that products can be added soon and a Helper is told to ask an admin, in Spanish and English, with no chips", async () => {
    for (const language of LOCALES) {
      for (const role of ["admin", "helper"] as const) {
        cleanup();
        requireAccount.mockResolvedValue({
          id: "a",
          email: "a@tienda.bo",
          role,
          active: true,
        });
        const section = await CatalogSection({ locale: language.locale });
        render(
          <NextIntlClientProvider
            locale={language.locale}
            messages={language.messages}
          >
            {section}
          </NextIntlClientProvider>,
        );

        expect(requireAccount).toHaveBeenLastCalledWith(language.locale);
        expect(screen.getByText(language.title)).toBeInTheDocument();
        expect(screen.getByText(language[role])).toBeInTheDocument();
        const other = role === "admin" ? language.helper : language.admin;
        expect(screen.queryByText(other)).not.toBeInTheDocument();
        expect(
          screen.queryByRole("group", { name: language.chips }),
        ).not.toBeInTheDocument();
        expect(
          screen.queryByRole("button", { name: language.all }),
        ).not.toBeInTheDocument();
      }
    }
  });
});
