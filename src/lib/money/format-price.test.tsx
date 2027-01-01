import path from "node:path";
import { pathToFileURL } from "node:url";

import { cleanup, render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it } from "vitest";

import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

// The one price format (spec 002, US-2).

type Currency = "BOB" | "USD";
type FormatPrice = (cents: number, currency: Currency) => string;

const CENTS = [50, 950, 1200, 125000, 9999999];
const AMOUNTS = ["0,50", "9,50", "12,00", "1.250,00", "99.999,99"];
const SYMBOLS: Record<Currency, string> = { BOB: "Bs", USD: "US$" };
const NO_BREAK_SPACE = "\u00a0";

const expected = (currency: Currency) =>
  AMOUNTS.map((amount) => `${SYMBOLS[currency]}${NO_BREAK_SPACE}${amount}`);

async function loadFormatPrice(): Promise<FormatPrice> {
  // A computed path, so typecheck and the build don't depend on the module.
  const modulePath = pathToFileURL(
    path.resolve(__dirname, "format-price.ts"),
  ).href;
  const { formatPrice } = (await import(/* @vite-ignore */ modulePath)) as {
    formatPrice: FormatPrice;
  };
  return formatPrice;
}

afterEach(cleanup);

describe("formatPrice", () => {
  it.each(["BOB", "USD"] as const)(
    "writes every amount in %s with the symbol, a no-break space, thousands dots and two decimals",
    async (currency) => {
      const formatPrice = await loadFormatPrice();

      expect(CENTS.map((cents) => formatPrice(cents, currency))).toEqual(
        expected(currency),
      );
    },
  );

  it("shows the same text inside the Spanish and the English app, for every currency and amount", async () => {
    const formatPrice = await loadFormatPrice();
    const Price = ({
      cents,
      currency,
    }: {
      cents: number;
      currency: Currency;
    }) => <span>{formatPrice(cents, currency)}</span>;

    const shown = (locale: "es" | "en", currency: Currency) =>
      CENTS.map((cents) => {
        const { container, unmount } = render(
          <NextIntlClientProvider locale={locale} messages={{ es, en }[locale]}>
            <Price cents={cents} currency={currency} />
          </NextIntlClientProvider>,
        );
        const text = container.textContent;
        unmount();
        return text;
      });

    for (const currency of ["BOB", "USD"] as const) {
      expect(shown("es", currency)).toEqual(expected(currency));
      expect(shown("en", currency)).toEqual(expected(currency));
    }
  });

  it("writes the same centavos in BOB and USD with only the symbol changed", async () => {
    const formatPrice = await loadFormatPrice();

    for (const cents of CENTS) {
      expect(formatPrice(cents, "USD")).toBe(
        formatPrice(cents, "BOB").replace(SYMBOLS.BOB, SYMBOLS.USD),
      );
      expect(formatPrice(cents, "USD")).not.toBe(formatPrice(cents, "BOB"));
    }
  });
});
