import { describe, expect, it } from "vitest";

import { normalizeText } from "./search-text";

describe("normalizeText", () => {
  it("normalizeText turns Azúcar, Aceite, Pañales and Paseña into azucar, aceite, panales and pasena, and trims and joins spaces", () => {
    expect(
      ["Azúcar", "Aceite", "Pañales", "Paseña"].map(normalizeText),
    ).toEqual(["azucar", "aceite", "panales", "pasena"]);
    expect(normalizeText("  Azúcar \t  Guabirá\u00a0\n1 kg  ")).toBe(
      "azucar guabira 1 kg",
    );
  });
});
