import { describe, expect, it } from "vitest";

import { navItems } from "./nav-items";

describe("navItems", () => {
  it("navItems gives an Admin home, users and settings, and gives a Helper none", () => {
    expect(navItems("admin")).toEqual([
      { key: "home", href: "/" },
      { key: "users", href: "/users" },
      { key: "settings", href: "/settings" },
    ]);
    expect(navItems("helper")).toEqual([]);
  });
});
