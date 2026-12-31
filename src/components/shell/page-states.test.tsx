import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

import { PageError, PageSkeleton } from "./page-states";

const inLocale = (locale: "es" | "en", children: ReactNode) => (
  <NextIntlClientProvider locale={locale} messages={{ es, en }[locale]}>
    {children}
  </NextIntlClientProvider>
);

afterEach(cleanup);

describe("page states", () => {
  it("PageSkeleton announces loading, and PageError shows its message and calls onRetry, in Spanish and English", () => {
    for (const { locale, loading, title, text, retry } of [
      {
        locale: "es",
        loading: "Cargando…",
        title: "No pudimos abrir esta página",
        text: "Revisa tu conexión e intenta otra vez.",
        retry: "Intentar otra vez",
      },
      {
        locale: "en",
        loading: "Loading…",
        title: "We couldn't open this page",
        text: "Check your connection and try again.",
        retry: "Try again",
      },
    ] as const) {
      render(inLocale(locale, <PageSkeleton />));
      expect(screen.getByRole("status", { name: loading })).toBeInTheDocument();
      cleanup();

      const onRetry = vi.fn();
      render(inLocale(locale, <PageError onRetry={onRetry} />));
      const alert = screen.getByRole("alert");
      expect(alert).toHaveTextContent(title);
      expect(alert).toHaveTextContent(text);
      fireEvent.click(screen.getByRole("button", { name: retry }));
      expect(onRetry).toHaveBeenCalledTimes(1);
      cleanup();
    }
  });
});
