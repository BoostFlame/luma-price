import { describe, expect, it } from "vitest";

import { isAdmin } from "./roles";

describe("isAdmin", () => {
  it("is true for an active Admin", () => {
    expect(isAdmin({ role: "admin", active: true })).toBe(true);
  });

  it("is false for a deactivated Admin", () => {
    expect(isAdmin({ role: "admin", active: false })).toBe(false);
  });

  it("is false for a Helper, active or not", () => {
    expect(isAdmin({ role: "helper", active: true })).toBe(false);
    expect(isAdmin({ role: "helper", active: false })).toBe(false);
  });

  it("is false when there is no profile", () => {
    expect(isAdmin(null)).toBe(false);
    expect(isAdmin(undefined)).toBe(false);
  });
});
