"use client";

import { useLayoutEffect } from "react";

import {
  applyTheme,
  readTheme,
  subscribeTheme,
  THEME_SCRIPT,
} from "@/lib/theme";

/**
 * The inline theme script. It runs from the server's HTML only; when React draws
 * it in the browser it is inert text, which avoids React's script warning.
 * See Next.js "preventing flash before hydration".
 */
export function ThemeScript() {
  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }}
    />
  );
}

/** Puts the choice back whenever React rebuilds <html>, as a new language does. */
export function ThemeSync() {
  useLayoutEffect(() => {
    const apply = () => applyTheme(readTheme());
    apply();
    return subscribeTheme(apply);
  }, []);
  return null;
}
