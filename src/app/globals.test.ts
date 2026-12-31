// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(
  fileURLToPath(new URL("./globals.css", import.meta.url)),
  "utf8",
);

/** The declarations of the first rule that has exactly this selector. */
function declarations(selector: string): string[] {
  const start = css.indexOf(`${selector} {`);
  expect(start, `globals.css has no "${selector}" block`).toBeGreaterThan(-1);
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  return body
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(";")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

describe("globals.css", () => {
  it("the dark colors for a dark phone and for a picked Dark theme are identical", () => {
    const picked = declarations(':root[data-theme="dark"]');
    const phone = declarations(':root:not([data-theme="light"])');

    expect(picked).toContain("color-scheme: dark");
    expect(picked).toContain("--background: #0b0f19");
    expect(picked).toEqual(phone);
    expect(css).toMatch(
      /@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme="light"\]\) \{/,
    );
  });
});
