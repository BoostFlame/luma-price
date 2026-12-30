import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyTheme,
  parseTheme,
  readTheme,
  saveTheme,
  THEME_KEY,
  THEME_SCRIPT,
} from "./theme";

const root = document.documentElement;

const blocked = () => {
  throw new Error("SecurityError");
};

const blockStorage = () =>
  vi.stubGlobal("localStorage", {
    getItem: blocked,
    setItem: blocked,
    removeItem: blocked,
  });

/** Runs the script the way the page does, on a page with no choice applied. */
function runScript() {
  root.removeAttribute("data-theme");
  new Function(THEME_SCRIPT)();
  return root.getAttribute("data-theme");
}

beforeEach(() => {
  localStorage.clear();
  root.removeAttribute("data-theme");
});
afterEach(() => vi.unstubAllGlobals());

describe("theme", () => {
  it("reads, saves and applies Light, Dark and System, treats unknown or blocked storage as System, and THEME_SCRIPT applies only light or dark", () => {
    expect(THEME_KEY).toBe("lumaprice-theme");
    expect(parseTheme("light")).toBe("light");
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("system")).toBe("system");
    expect(parseTheme("purple")).toBe("system");
    expect(parseTheme(null)).toBe("system");

    expect(readTheme()).toBe("system");
    for (const choice of ["light", "dark"] as const) {
      saveTheme(choice);
      expect(localStorage.getItem(THEME_KEY)).toBe(choice);
      expect(readTheme()).toBe(choice);
      applyTheme(choice);
      expect(root.getAttribute("data-theme")).toBe(choice);
      expect(runScript()).toBe(choice);
    }

    saveTheme("system");
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(readTheme()).toBe("system");
    applyTheme("dark");
    applyTheme("system");
    expect(root.hasAttribute("data-theme")).toBe(false);
    expect(runScript()).toBeNull();

    for (const stored of ["system", "purple"]) {
      localStorage.setItem(THEME_KEY, stored);
      expect(readTheme()).toBe("system");
      expect(runScript()).toBeNull();
    }

    // Blocked storage: System, and a new choice is kept while the page is open.
    localStorage.clear();
    blockStorage();
    expect(readTheme()).toBe("system");
    expect(runScript()).toBeNull();
    expect(() => saveTheme("dark")).not.toThrow();
    expect(readTheme()).toBe("dark");
  });
});
