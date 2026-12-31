/**
 * A new language is a new page, so the account menu leaves a one-time note in
 * the tab to open itself again.
 */
const KEY = "lumaprice-reopen-menu";

export function markReopenMenu() {
  try {
    sessionStorage.setItem(KEY, "1");
  } catch {
    // Storage is blocked: the menu just stays closed.
  }
}

/** True once after markReopenMenu. Reading the note erases it. */
export function takeReopenMenu(): boolean {
  try {
    const marked = sessionStorage.getItem(KEY) !== null;
    sessionStorage.removeItem(KEY);
    return marked;
  } catch {
    return false;
  }
}
