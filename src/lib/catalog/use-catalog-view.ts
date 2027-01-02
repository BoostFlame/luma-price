"use client";

import { useSyncExternalStore } from "react";

import { readColumns, subscribeColumns, USUAL_COLUMNS } from "./columns";
import { NO_FILTERS, readListView, subscribeListView } from "./list-view";

/** The picked category and brand. The server has none. */
export function useListView() {
  return useSyncExternalStore(
    subscribeListView,
    readListView,
    () => NO_FILTERS,
  );
}

/** What this device shows. The server shows the usual columns. */
export function useColumns() {
  return useSyncExternalStore(
    subscribeColumns,
    readColumns,
    () => USUAL_COLUMNS,
  );
}
