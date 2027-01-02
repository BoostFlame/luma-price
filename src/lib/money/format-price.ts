// The one price format (spec 002, US-2). Every screen that shows a price uses
// it, so a price reads the same on every device and in both languages.

// The database check store_settings_currency_supported is the twin of this
// list; change them together.
export const CURRENCIES = ["BOB", "USD"] as const;

export type Currency = (typeof CURRENCIES)[number];

// Our own symbols: browsers and Node don't agree on them.
const SYMBOLS: Record<Currency, string> = { BOB: "Bs", USD: "US$" };

// Always es-BO, whatever the language of the app.
const amount = new Intl.NumberFormat("es-BO", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: true,
});

/** 950 centavos in BOB is "Bs 9,50". Never converts between currencies. */
export function formatPrice(cents: number, currency: Currency): string {
  // A no-break space keeps the symbol and the number on one line.
  return `${SYMBOLS[currency]}\u00a0${amount.format(cents / 100)}`;
}
