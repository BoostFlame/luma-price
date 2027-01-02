import type { Locale } from "@/i18n/routing";

// The store's day, whatever the device's or the server's time zone.
const options: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "America/La_Paz",
};

const english = new Intl.DateTimeFormat("en-US", options);
const spanish = new Intl.DateTimeFormat("es", options);

/** "12 dic 2026" in Spanish, "Dec 12, 2026" in English. */
export function formatUpdated(iso: string, locale: Locale): string {
  const date = new Date(iso);
  if (locale === "en") return english.format(date);
  const parts = spanish.formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  // Put together by hand: runtimes disagree on the dot and the "de".
  return `${part("day")}\u00a0${part("month").replace(".", "")}\u00a0${part("year")}`;
}
