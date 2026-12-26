// @vitest-environment node
import { describe, expect, it } from "vitest";

import { isPublicPath, safeNextPath, splitLocale } from "./paths";

describe("splitLocale", () => {
  it.each([
    ["/", "es", "/"],
    ["/en", "en", "/"],
    ["/es", "es", "/"],
    ["/en/sign-in", "en", "/sign-in"],
    ["/reset-password/new", "es", "/reset-password/new"],
    ["/english", "es", "/english"],
  ])("%s is %s %s", (pathname, locale, path) => {
    expect(splitLocale(pathname)).toEqual({ locale, path });
  });
});

describe("isPublicPath", () => {
  it("opens only sign in, reset request and new password", () => {
    expect(isPublicPath("/sign-in")).toBe(true);
    expect(isPublicPath("/sign-in/")).toBe(true);
    expect(isPublicPath("/reset-password")).toBe(true);
    expect(isPublicPath("/reset-password/new")).toBe(true);
    expect(isPublicPath("/")).toBe(false);
    expect(isPublicPath("/reset-password/done")).toBe(false);
    expect(isPublicPath("/sign-in-x")).toBe(false);
  });
});

describe("safeNextPath", () => {
  it.each([
    ["/", "/"],
    ["/products/a.b", "/products/a.b"],
    ["/reset-password/done?x=1", "/reset-password/done?x=1"],
    ["/en/products?q=az%C3%BAcar", "/products?q=az%C3%BAcar"],
    ["/en", "/"],
  ])("keeps the inside path %s", (value, expected) => {
    expect(safeNextPath(value)).toBe(expected);
  });

  it.each([
    undefined,
    null,
    ["/a"],
    "",
    "products",
    "https://example.com",
    "//example.com",
    "/\\example.com",
    "/\t/example.com",
    "/a\nb",
    "/en//example.com",
    "/.//example.com",
    "/a/..//example.com",
    "javascript:alert(1)",
    "/sign-in",
    "/en/sign-in?next=/a",
    "/reset-password",
    "/reset-password/new?token_hash=x",
  ])("sends %j home", (value) => {
    expect(safeNextPath(value)).toBe("/");
  });
});
