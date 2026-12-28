// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  decodeReturn,
  encodeReturn,
  googleFailure,
  parseReason,
} from "./google-return";

const failure = (params: Record<string, string>) =>
  googleFailure(new URLSearchParams(params));

const home = { next: "/", locale: "es" };

describe("googleFailure", () => {
  it("maps signup_disabled, user_banned, over_request_rate_limit, access_denied and unknown errors to a reason", () => {
    const error = "access_denied";
    expect(failure({ error, error_code: "signup_disabled" })).toBe("no-access");
    expect(failure({ error, error_code: "user_banned" })).toBe("refused");
    expect(failure({ error, error_code: "over_request_rate_limit" })).toBe(
      "many",
    );
    expect(failure({ error })).toBe("unfinished");
    expect(failure({ error: "server_error", error_code: "something" })).toBe(
      "unfinished",
    );
    expect(failure({})).toBeNull();
    expect(failure({ code: "abc" })).toBeNull();
  });
});

describe("parseReason", () => {
  it("reads only the known sign-in reasons", () => {
    for (const reason of [
      "deactivated",
      "unavailable",
      "refused",
      "no-access",
      "unfinished",
      "many",
    ]) {
      expect(parseReason(reason)).toBe(reason);
    }
    for (const value of ["", "wrong", undefined, null, ["many"]]) {
      expect(parseReason(value)).toBeNull();
    }
  });
});

describe("decodeReturn", () => {
  it("reads back what encodeReturn wrote", () => {
    const saved = { next: "/products?x=1", locale: "en" as const };
    expect(decodeReturn(encodeReturn(saved))).toEqual(saved);
  });

  it("answers home in Spanish for a missing or broken value", () => {
    for (const value of [undefined, "", "not json", "null", '{"next":1}']) {
      expect(decodeReturn(value)).toEqual(home);
    }
  });

  it("never returns a page outside the app", () => {
    for (const next of [
      "https://example.com",
      "//example.com",
      "/\\example.com",
    ]) {
      const value = JSON.stringify({ next, locale: "en" });
      expect(decodeReturn(value).next).toBe("/");
    }
  });

  it("goes home instead of keeping a page longer than 2000 characters", () => {
    const next = `/${"a".repeat(2000)}`;
    expect(decodeReturn(encodeReturn({ next, locale: "en" })).next).toBe("/");
  });
});
