import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

import { SignInCard } from "./sign-in-card";

const startGoogle = vi.fn();

vi.mock("@/lib/auth/google-actions", () => ({
  startGoogle: (next: string, locale: string) => startGoogle(next, locale),
}));
vi.mock("@/lib/auth/actions", () => ({ signIn: vi.fn() }));

const card = (locale: "es" | "en", passwordSignIn: boolean) => (
  <NextIntlClientProvider locale={locale} messages={{ es, en }[locale]}>
    <SignInCard
      locale={locale}
      next="/"
      initialNotice={null}
      passwordSignIn={passwordSignIn}
    />
  </NextIntlClientProvider>
);

const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

describe("SignInCard", () => {
  it("with password sign-in off, shows only the Google button and its note, in Spanish and English", () => {
    for (const { locale, google, hint } of [
      {
        locale: "es",
        google: "Continuar con Google",
        hint: "Usa la cuenta de Google que agregó el administrador.",
      },
      {
        locale: "en",
        google: "Continue with Google",
        hint: "Use the Google account the admin added.",
      },
    ] as const) {
      const { container } = render(card(locale, false));
      expect(button(google)).toBeEnabled();
      expect(screen.getAllByRole("button")).toHaveLength(1);
      expect(screen.queryAllByRole("link")).toHaveLength(0);
      expect(container.querySelector("input:not([type=hidden])")).toBeNull();
      expect(screen.getByText(hint)).toBeInTheDocument();
      cleanup();
    }
  });

  it("hides the option and an open password form when passwordSignIn turns false", () => {
    const view = render(card("es", true));
    fireEvent.click(button("Entrar con correo y contraseña"));
    expect(screen.getByLabelText("Correo electrónico")).toBeInTheDocument();
    expect(button("Volver a solo Google")).toHaveAttribute(
      "aria-expanded",
      "true",
    );

    view.rerender(card("es", false));

    expect(screen.queryByLabelText("Correo electrónico")).toBeNull();
    expect(screen.queryByText("o con tu contraseña")).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(button("Continuar con Google")).toBeEnabled();
  });

  it("disables the button and shows Abriendo Google… or Opening Google… while it waits", async () => {
    startGoogle.mockReturnValue(new Promise(() => {}));
    for (const { locale, google, opening } of [
      {
        locale: "es",
        google: "Continuar con Google",
        opening: "Abriendo Google…",
      },
      {
        locale: "en",
        google: "Continue with Google",
        opening: "Opening Google…",
      },
    ] as const) {
      render(card(locale, false));
      fireEvent.click(button(google));

      const waiting = await screen.findByRole("button", { name: opening });
      expect(waiting).toBeDisabled();
      expect(waiting).toHaveAttribute("aria-busy", "true");
      expect(startGoogle).toHaveBeenLastCalledWith("/", locale);
      cleanup();
    }
  });
});
