import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { getPublicEnv, getServerEnv } from "./env";

const SECRET = "test-service-role-secret-value";

const valid = {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: SECRET,
};

describe("getPublicEnv", () => {
  it("returns the URL and anon key when both are valid", () => {
    expect(getPublicEnv(valid)).toEqual({
      NEXT_PUBLIC_SUPABASE_URL: valid.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: valid.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    });
  });

  it("never returns the service-role key", () => {
    expect(JSON.stringify(getPublicEnv(valid))).not.toContain(SECRET);
  });

  it("names a missing URL", () => {
    expect(() =>
      getPublicEnv({ ...valid, NEXT_PUBLIC_SUPABASE_URL: undefined }),
    ).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it("rejects a URL that is not a URL", () => {
    expect(() =>
      getPublicEnv({ ...valid, NEXT_PUBLIC_SUPABASE_URL: "not a url" }),
    ).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it("names an empty anon key", () => {
    expect(() =>
      getPublicEnv({ ...valid, NEXT_PUBLIC_SUPABASE_ANON_KEY: "" }),
    ).toThrow(/NEXT_PUBLIC_SUPABASE_ANON_KEY/);
  });
});

describe("getServerEnv", () => {
  it("returns every value when all are valid", () => {
    expect(getServerEnv(valid)).toEqual(valid);
  });

  it("names a missing service-role key", () => {
    expect(() =>
      getServerEnv({ ...valid, SUPABASE_SERVICE_ROLE_KEY: undefined }),
    ).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
  });

  it("never prints a secret value in its error", () => {
    let message = "";
    try {
      getServerEnv({ ...valid, NEXT_PUBLIC_SUPABASE_URL: SECRET });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/NEXT_PUBLIC_SUPABASE_URL/);
    expect(message).not.toContain(SECRET);
  });
});

describe(".env.example", () => {
  const example = readFileSync(
    path.resolve(__dirname, "../../.env.example"),
    "utf8",
  );
  const names = example
    .split("\n")
    .map((line) => line.match(/^([A-Z0-9_]+)=/)?.[1])
    .filter((name): name is string => Boolean(name));

  it("lists exactly the variables the app reads", () => {
    expect(names.sort()).toEqual(Object.keys(getServerEnv(valid)).sort());
  });

  it("holds placeholders, not real keys", () => {
    // Real Supabase keys are JWTs (eyJ...) or sb_secret_/sb_publishable_ keys.
    expect(example).not.toMatch(/eyJ[\w-]{10,}|sb_(secret|publishable)_/);
  });
});
