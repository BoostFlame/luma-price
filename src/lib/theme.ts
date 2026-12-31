/**
 * The theme picked on this device: Light, Dark, or System (follow the device).
 * Only Light and Dark are stored, and applied as data-theme on <html>.
 */
export const THEME_KEY = "lumaprice-theme";

export type ThemeChoice = "light" | "dark" | "system";

export function parseTheme(value: unknown): ThemeChoice {
  return value === "light" || value === "dark" ? value : "system";
}

/** A choice the browser refused to store. It lasts while the page is open. */
let unsaved: ThemeChoice | null = null;
const listeners = new Set<() => void>();

export function readTheme(): ThemeChoice {
  if (unsaved) return unsaved;
  try {
    return parseTheme(localStorage.getItem(THEME_KEY));
  } catch {
    return "system";
  }
}

export function saveTheme(choice: ThemeChoice) {
  try {
    if (choice === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
    unsaved = null;
  } catch {
    unsaved = choice;
  }
  for (const listener of listeners) listener();
}

export function applyTheme(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", choice);
}

/** Calls back when the choice changes, here or in another tab. */
export function subscribeTheme(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_KEY || event.key === null) onChange();
  };
  listeners.add(onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * Runs before the page is drawn, so a picked theme never flashes the other one.
 * A constant: nothing from a person or a request may be added to it.
 */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}`;
