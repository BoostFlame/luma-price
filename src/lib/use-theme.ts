"use client";

import { useSyncExternalStore } from "react";

import {
  applyTheme,
  readTheme,
  saveTheme,
  subscribeTheme,
  type ThemeChoice,
} from "./theme";

function setTheme(choice: ThemeChoice) {
  saveTheme(choice);
  applyTheme(choice);
}

/** The device's theme choice. The server doesn't know it and says "system". */
export function useTheme() {
  const choice = useSyncExternalStore(
    subscribeTheme,
    readTheme,
    (): ThemeChoice => "system",
  );
  return [choice, setTheme] as const;
}
