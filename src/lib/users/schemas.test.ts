import { describe, expect, it } from "vitest";

import { addPersonSchema } from "./schemas";

describe("addPersonSchema", () => {
  it("addPersonSchema trims and lowercases the email, and refuses an invalid email and an unknown role", () => {
    expect(
      addPersonSchema.parse({
        email: "  Julia.Rojas@Tienda.BO ",
        role: "admin",
      }),
    ).toEqual({ email: "julia.rojas@tienda.bo", role: "admin" });
    expect(
      addPersonSchema.parse({ email: "luis@tienda.bo", role: "helper" }),
    ).toEqual({ email: "luis@tienda.bo", role: "helper" });

    for (const email of ["", "julia.rojas@", "julia", undefined]) {
      const result = addPersonSchema.safeParse({ email, role: "helper" });
      expect(result.success, String(email)).toBe(false);
      expect(result.error?.issues[0]?.path).toEqual(["email"]);
    }
    for (const role of ["owner", "Admin", "", undefined]) {
      const result = addPersonSchema.safeParse({
        email: "julia@tienda.bo",
        role,
      });
      expect(result.success, String(role)).toBe(false);
      expect(result.error?.issues[0]?.path).toEqual(["role"]);
    }
  });
});
