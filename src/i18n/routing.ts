import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: ["es", "en"],
  defaultLocale: "es",
  // Spanish lives at "/", English at "/en".
  localePrefix: "as-needed",
  // Always start in Spanish, even on phones set to English; users switch
  // with the language links.
  localeDetection: false,
});

export type Locale = (typeof routing.locales)[number];
