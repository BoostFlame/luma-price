import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { markReopenMenu, takeReopenMenu } from "./reopen-menu";

const blocked = () => {
  throw new Error("SecurityError");
};

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("reopen menu", () => {
  it("takeReopenMenu is true once after markReopenMenu, then false, and false when storage is blocked", () => {
    expect(takeReopenMenu()).toBe(false);
    markReopenMenu();
    expect(takeReopenMenu()).toBe(true);
    expect(takeReopenMenu()).toBe(false);

    vi.stubGlobal("sessionStorage", {
      getItem: blocked,
      setItem: blocked,
      removeItem: blocked,
    });
    expect(() => markReopenMenu()).not.toThrow();
    expect(takeReopenMenu()).toBe(false);
  });
});
