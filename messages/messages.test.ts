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

  it("has the Google sign-in texts in both languages", () => {
    expect(es.SignIn).toMatchObject({
      google: "Continuar con Google",
      googleOpening: "Abriendo Google…",
      googleHint: "Usa la cuenta de Google que agregó el administrador.",
      noAccessTitle: "Esta cuenta no tiene acceso",
      noAccess:
        "Pide al administrador de la tienda que agregue tu correo de Google, o elige otra cuenta.",
      unfinishedTitle: "No terminaste de entrar",
      unfinished: "Volviste de Google sin entrar. Intenta otra vez.",
      withPassword: "Entrar con correo y contraseña",
      orPassword: "o con tu contraseña",
      backToGoogle: "Volver a solo Google",
    });
    expect(en.SignIn).toMatchObject({
      google: "Continue with Google",
      googleOpening: "Opening Google…",
      googleHint: "Use the Google account the admin added.",
      noAccessTitle: "This account doesn't have access",
      noAccess:
        "Ask the store's admin to add your Google email, or choose another account.",
      unfinishedTitle: "You didn't finish signing in",
      unfinished: "You came back from Google without signing in. Try again.",
      withPassword: "Sign in with email and password",
      orPassword: "or with your password",
      backToGoogle: "Back to Google only",
    });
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
