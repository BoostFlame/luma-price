/**
 * What the product list shows besides the name, picked on this device. Stored
 * like the theme (src/lib/theme.ts).
 */
export const COLUMNS = ["brand", "category", "updated", "box", "unit"] as const;

export type Column = (typeof COLUMNS)[number];

export const USUAL_COLUMNS: Column[] = ["brand", "box", "unit"];

const COLUMNS_KEY = "lumaprice-columns";

const isPrice = (column: Column) => column === "box" || column === "unit";

/** The saved text as columns. Anything damaged gives the usual ones. */
export function parseColumns(saved: string | null): Column[] {
  if (saved === null) return USUAL_COLUMNS;
  try {
    const value: unknown = JSON.parse(saved);
    if (!Array.isArray(value)) return USUAL_COLUMNS;
    const known: readonly unknown[] = COLUMNS;
    if (!value.every((item) => known.includes(item))) return USUAL_COLUMNS;
    const columns = COLUMNS.filter((column) => value.includes(column));
    return columns.some(isPrice) ? columns : USUAL_COLUMNS;
  } catch {
    return USUAL_COLUMNS;
  }
}

/** The last price shown can't be hidden. */
export function isLocked(columns: readonly Column[], column: Column): boolean {
  return (
    isPrice(column) &&
    columns.includes(column) &&
    columns.filter(isPrice).length === 1
  );
}

export function toggleColumn(columns: Column[], column: Column): Column[] {
  if (isLocked(columns, column)) return columns;
  const shown = columns.includes(column);
  return COLUMNS.filter((item) =>
    item === column ? !shown : columns.includes(item),
  );
}

export const isChanged = (columns: readonly Column[]): boolean =>
  columns.join() !== USUAL_COLUMNS.join();

/** A choice the browser refused to store. It lasts while the page is open. */
let unsaved: Column[] | null = null;
// React's store needs the same array until the saved text changes.
let last = { text: null as string | null, columns: USUAL_COLUMNS };
const listeners = new Set<() => void>();

export function readColumns(): Column[] {
  if (unsaved) return unsaved;
  let text: string | null;
  try {
    text = localStorage.getItem(COLUMNS_KEY);
  } catch {
    return USUAL_COLUMNS;
  }
  if (text !== last.text) last = { text, columns: parseColumns(text) };
  return last.columns;
}

export function saveColumns(columns: Column[]) {
  try {
    if (isChanged(columns)) {
      localStorage.setItem(COLUMNS_KEY, JSON.stringify(columns));
    } else localStorage.removeItem(COLUMNS_KEY);
    unsaved = null;
  } catch {
    unsaved = columns;
  }
  for (const listener of listeners) listener();
}

/** Calls back when the choice changes, here or in another tab. */
export function subscribeColumns(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === COLUMNS_KEY || event.key === null) onChange();
  };
  listeners.add(onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}
