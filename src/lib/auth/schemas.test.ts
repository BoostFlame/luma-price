// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  fieldErrors,
  newPasswordSchema,
  resetRequestSchema,
  signInSchema,
} from "./schemas";

function errorsOf(result: ReturnType<typeof signInSchema.safeParse> | object) {
  const parsed = result as ReturnType<typeof newPasswordSchema.safeParse>;
  return parsed.success ? {} : fieldErrors(parsed.error);
}

describe("signInSchema", () => {
  it("trims and lowercases the email and leaves the password alone", () => {
    expect(
      signInSchema.parse({
        email: "  Ayudante@Tienda.BO ",
        password: " secreto ",
      }),
    ).toEqual({ email: "ayudante@tienda.bo", password: " secreto " });
  });

  it("refuses huge values", () => {
    expect(
      errorsOf(
        signInSchema.safeParse({
          email: `${"a".repeat(250)}@tienda.bo`,
          password: "x".repeat(1025),
        }),
      ),
    ).toEqual({ email: "emailInvalid", password: "passwordLong" });
  });

  it("reports each field", () => {
    expect(
      errorsOf(signInSchema.safeParse({ email: "ayudante@", password: "" })),
    ).toEqual({ email: "emailInvalid", password: "passwordMissing" });
    expect(
      errorsOf(signInSchema.safeParse({ email: null, password: null })),
    ).toEqual({ email: "emailInvalid", password: "passwordMissing" });
  });
});

describe("resetRequestSchema", () => {
  it("needs a valid email", () => {
    expect(resetRequestSchema.safeParse({ email: "a@tienda.bo" }).success).toBe(
      true,
    );
    expect(errorsOf(resetRequestSchema.safeParse({ email: "x" }))).toEqual({
      email: "emailInvalid",
    });
  });
});

describe("newPasswordSchema", () => {
  const check = (password: string, repeat = password) =>
    errorsOf(newPasswordSchema.safeParse({ password, repeat }));

  it("needs at least 8 characters", () => {
    expect(check("1234567")).toEqual({ password: "passwordShort" });
    expect(check("12345678")).toEqual({});
  });

  it("stops at 72 bytes, counting accents as two", () => {
    expect(check("ñ".repeat(36))).toEqual({});
    expect(check("ñ".repeat(37))).toEqual({ password: "passwordLong" });
  });

  it("needs both to match, and reports both problems at once", () => {
    expect(check("12345678", "12345679")).toEqual({
      repeat: "passwordMismatch",
    });
    expect(check("tienda", "tienda1")).toEqual({
      password: "passwordShort",
      repeat: "passwordMismatch",
    });
  });
});
