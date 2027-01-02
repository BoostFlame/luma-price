// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

// Every screen uses the one price format (AC-2.4): no other app file formats
// numbers or writes a currency symbol.
const root = path.resolve(__dirname, "../../..");
const FORMATS_PRICES =
  /NumberFormat|format\.number\(|formatter\.number\(|\.toFixed\(|\.toLocaleString\(|\bBs\b|\bUS\$/;

const appFiles = () =>
  readdirSync(path.join(root, "src"), { recursive: true, encoding: "utf8" })
    .map((file) => `src/${file.split(path.sep).join("/")}`)
    .filter(
      (file) =>
        /\.tsx?$/.test(file) &&
        // Type declarations hold no code, and can't be transpiled.
        !file.endsWith(".d.ts") &&
        !/\.test\.tsx?$/.test(file) &&
        !file.startsWith("src/app/designs/"),
    );

/** The file's code without its comments. */
const code = (file: string) =>
  ts.transpileModule(readFileSync(path.join(root, file), "utf8"), {
    fileName: file,
    compilerOptions: {
      removeComments: true,
      jsx: ts.JsxEmit.Preserve,
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
    },
  }).outputText;

describe("one price format", () => {
  it("src/lib/money/format-price.ts is the only app file that formats numbers or writes a currency symbol", () => {
    const found = appFiles().filter((file) => FORMATS_PRICES.test(code(file)));

    expect(found).toEqual(["src/lib/money/format-price.ts"]);
  });
});
