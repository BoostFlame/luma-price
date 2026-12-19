import { describe, expect, it } from "vitest";
import en from "./en.json";
import es from "./es.json";

type Tree = { [key: string]: string | Tree };

/** Flattens nested messages into dotted keys, e.g. "Home.title". */
function keysOf(tree: Tree, prefix = ""): string[] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "string" ? [path] : keysOf(value, path);
  });
}

describe("messages", () => {
  it("es and en define exactly the same keys", () => {
    expect(keysOf(en).sort()).toEqual(keysOf(es).sort());
  });

  it("has no empty strings", () => {
    for (const messages of [es, en] as Tree[]) {
      const flat = keysOf(messages);
      for (const key of flat) {
        const value = key
          .split(".")
          .reduce<string | Tree>(
            (node, part) => (node as Tree)[part],
            messages,
          );
        expect(value, key).not.toBe("");
      }
    }
  });
});
