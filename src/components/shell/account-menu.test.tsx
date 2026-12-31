import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Activity } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

import { AccountMenu } from "./account-menu";

const signOut = vi.fn();
const replace = vi.fn();

vi.mock("@/lib/auth/actions", () => ({
  signOut: (locale: string) => signOut(locale),
}));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(),
}));

const menu = (locale: "es" | "en") => (
  <NextIntlClientProvider locale={locale} messages={{ es, en }[locale]}>
    <AccountMenu email="ayudante@tienda.bo" role="helper" locale={locale} />
  </NextIntlClientProvider>
);

const button = (name: string) => screen.getByRole("button", { name });
const group = (name: string) => screen.getByRole("group", { name });
const radio = (name: string) => screen.getByRole("radio", { name });

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AccountMenu", () => {
  it("offline, disables the language choice and Sign out, each with its note, and leaves the theme enabled, in Spanish and English", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

    for (const text of [
      {
        locale: "es",
        open: "Abrir mi cuenta: ayudante@tienda.bo",
        language: "Idioma",
        languageNote: "Necesitas internet para cambiar el idioma.",
        theme: "Tema",
        themes: ["Claro", "Oscuro", "Sistema"],
        signOut: "Cerrar sesión",
        signOutNote: "Necesitas internet para cerrar sesión.",
      },
      {
        locale: "en",
        open: "Open my account: ayudante@tienda.bo",
        language: "Language",
        languageNote: "You need internet to change the language.",
        theme: "Theme",
        themes: ["Light", "Dark", "System"],
        signOut: "Sign out",
        signOutNote: "You need internet to sign out.",
      },
    ] as const) {
      render(menu(text.locale));
      fireEvent.click(button(text.open));

      expect(radio("Español")).toBeDisabled();
      expect(radio("English")).toBeDisabled();
      expect(group(text.language)).toHaveAccessibleDescription(
        text.languageNote,
      );

      expect(group(text.theme)).toBeInTheDocument();
      for (const theme of text.themes) expect(radio(theme)).toBeEnabled();

      expect(button(text.signOut)).toHaveAttribute("aria-disabled", "true");
      expect(screen.getByText(text.signOutNote)).toBeInTheDocument();
      fireEvent.click(button(text.signOut));
      expect(signOut).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it("draws Sign out flat and grey, without the glass style, offline and while signing out", async () => {
    // `glass` sets its own background, border and shadow, which beat the grey
    // classes, so a button that can't be used must not have it.
    const flat = ["bg-muted", "border", "border-border", "shadow-none"];
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(menu("es"));
    fireEvent.click(button("Abrir mi cuenta: ayudante@tienda.bo"));
    expect(button("Cerrar sesión")).toHaveClass(...flat);
    expect(button("Cerrar sesión")).not.toHaveClass("glass");
    cleanup();

    onLine.mockReturnValue(true);
    signOut.mockReturnValue(new Promise(() => {}));
    render(menu("es"));
    fireEvent.click(button("Abrir mi cuenta: ayudante@tienda.bo"));
    expect(button("Cerrar sesión")).toHaveClass("glass");
    fireEvent.click(button("Cerrar sesión"));
    const waiting = await screen.findByRole("button", {
      name: "Cerrando sesión…",
    });
    expect(waiting).toHaveClass(...flat);
    expect(waiting).not.toHaveClass("glass");
  });

  it("keeps each page's language choice working when Next.js hides one page and shows another", async () => {
    // As after a language change: both pages stay in the document.
    const pages = (shown: "es" | "en") => (
      <>
        {(["es", "en"] as const).map((locale) => (
          <Activity key={locale} mode={locale === shown ? "visible" : "hidden"}>
            {menu(locale)}
          </Activity>
        ))}
      </>
    );
    const view = render(pages("es"));
    fireEvent.click(button("Abrir mi cuenta: ayudante@tienda.bo"));
    fireEvent.click(radio("English"));

    for (const [shown, next, current] of [
      ["en", "Español", "English"],
      ["es", "English", "Español"],
      ["en", "Español", "English"],
    ] as const) {
      await act(async () => view.rerender(pages(shown)));
      const dialog = await screen.findByRole("dialog");
      expect(screen.getAllByRole("dialog")).toHaveLength(1);
      expect(
        within(dialog).getByRole("radio", { name: current }),
      ).toBeChecked();
      // The hidden page's menu stays in the document. Every group, seen or
      // not, keeps its own checked radio.
      for (const choice of document.querySelectorAll("fieldset")) {
        expect(choice.querySelector("input:checked")).not.toBeNull();
      }

      replace.mockClear();
      fireEvent.click(within(dialog).getByRole("radio", { name: next }));
      expect(replace).toHaveBeenCalledTimes(1);
    }
  });

  it("shows Cerrando sesión… while signing out, then the still-signed-in error if it fails, and works on a second try", async () => {
    let answer: (state: { status: "idle" | "error" }) => void = () => {};
    signOut.mockImplementation(
      () => new Promise((resolve) => (answer = resolve)),
    );
    render(menu("es"));
    fireEvent.click(button("Abrir mi cuenta: ayudante@tienda.bo"));

    fireEvent.click(button("Cerrar sesión"));
    const waiting = await screen.findByRole("button", {
      name: "Cerrando sesión…",
    });
    expect(waiting).toHaveAttribute("aria-busy", "true");
    expect(waiting).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(waiting);
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith("es");

    answer({ status: "error" });
    expect(
      await screen.findByText("No pudimos cerrar tu sesión"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Sigues dentro. Intenta otra vez."),
    ).toBeInTheDocument();

    fireEvent.click(
      await screen.findByRole("button", { name: "Cerrar sesión" }),
    );
    expect(
      await screen.findByRole("button", { name: "Cerrando sesión…" }),
    ).toBeInTheDocument();
    expect(signOut).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("No pudimos cerrar tu sesión")).toBeNull();
    answer({ status: "idle" });
  });
});
