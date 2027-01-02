/**
 * The list's filters and the place to come back to, kept in memory: they last
 * while the app is open, and a reload starts with all products. Only event
 * handlers and effects write here, so the server never does.
 */
import type { Filters } from "./filter";

export const NO_FILTERS: Filters = { categoryId: null, brandKey: null };

let filters = NO_FILTERS;
// Apart from the filters: saving it must not redraw the list being left.
let returnScroll: number | null = null;
const listeners = new Set<() => void>();

export const readListView = () => filters;

export function subscribeListView(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

export function setFilters(next: Filters) {
  filters = next;
  for (const listener of listeners) listener();
}

export function leaveForProduct(scrollY: number) {
  returnScroll = scrollY;
}

/** Where the list was when a product was opened from it, until it's restored. */
export const readReturnScroll = () => returnScroll;

export const cameFromList = () => returnScroll !== null;

export function clearReturn() {
  returnScroll = null;
}
