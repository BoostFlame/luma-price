import { afterEach, describe, expect, it, vi } from "vitest";

import {
  isChanged,
  isLocked,
  parseColumns,
  readColumns,
  saveColumns,
  toggleColumn,
} from "./columns";

const USUAL = ["brand", "box", "unit"];
const KEY = "lumaprice-columns";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("columns", () => {
  it("starts with brand, box and unit, never hides the last price, and falls back to the usual columns when the saved choice is damaged or blocked", () => {
    expect(readColumns()).toEqual(USUAL);
    expect(isChanged(readColumns())).toBe(false);

    const more = toggleColumn(readColumns(), "category");
    expect(more).toEqual(["brand", "category", "box", "unit"]);
    expect(isChanged(more)).toBe(true);

    const unitOnly = toggleColumn(readColumns(), "box");
    expect(unitOnly).toEqual(["brand", "unit"]);
    expect(isLocked(unitOnly, "unit")).toBe(true);
    expect(isLocked(unitOnly, "brand")).toBe(false);
    expect(isLocked(readColumns(), "unit")).toBe(false);
    expect(toggleColumn(unitOnly, "unit")).toEqual(unitOnly);

    saveColumns(unitOnly);
    expect(localStorage.getItem(KEY)).not.toBeNull();
    expect(readColumns()).toEqual(unitOnly);
    // The same array until the saved text changes, as React's store needs.
    expect(readColumns()).toBe(readColumns());

    // Damaged: not JSON, not a list, unknown names, or no price at all.
    for (const saved of [
      "{oops",
      '{"box":true}',
      '"box"',
      '["colour"]',
      '["brand"]',
      "[]",
    ]) {
      expect(parseColumns(saved), saved).toEqual(USUAL);
      localStorage.setItem(KEY, saved);
      expect(readColumns(), saved).toEqual(USUAL);
    }

    // Blocked storage: the usual columns, and a choice lasts while the page does.
    localStorage.clear();
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readColumns()).toEqual(USUAL);
    saveColumns(["unit"]);
    expect(readColumns()).toEqual(["unit"]);
  });
});
