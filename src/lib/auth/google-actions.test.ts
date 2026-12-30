// @vitest-environment node
import { AuthApiError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { startGoogle } from "./google-actions";

const signInWithOAuth = vi.fn();
const setCookie = vi.fn();
let origin: string | null;

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { signInWithOAuth } }),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(origin === null ? {} : { origin }),
  cookies: async () => ({
    get: () => undefined,
    set: setCookie,
    delete: vi.fn(),
  }),
}));

const GOOGLE = "http://supabase.test/auth/v1/authorize?provider=google";

/** The last cookie set, whichever of the two forms `set` was called with. */
function savedCookie() {
  const [first, value, options] = setCookie.mock.lastCall ?? [];
  return typeof first === "string" ? { name: first, value, ...options } : first;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  origin = "http://localhost:3000";
  signInWithOAuth.mockResolvedValue({ data: { url: GOOGLE }, error: null });
});

describe("startGoogle", () => {
  it("saves the checked page and language, and returns an error when the address can't be built", async () => {
    expect(await startGoogle("/products?x=1", "en")).toEqual({
      status: "ready",
      url: GOOGLE,
    });
    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: {
        redirectTo: "http://localhost:3000/api/auth/callback",
        queryParams: { prompt: "select_account" },
        skipBrowserRedirect: true,
      },
    });
    expect(savedCookie()).toMatchObject({
      name: "google-sign-in",
      httpOnly: true,
      sameSite: "lax",
      path: "/api/auth/callback",
      maxAge: 600,
    });
    expect(JSON.parse(savedCookie().value)).toEqual({
      next: "/products?x=1",
      locale: "en",
    });

    await startGoogle("//example.com", "xx");
    expect(JSON.parse(savedCookie().value)).toEqual({
      next: "/",
      locale: "es",
    });

    setCookie.mockClear();
    for (const bad of [null, "null", "ftp://example.com"]) {
      origin = bad;
      expect(await startGoogle("/", "es")).toEqual({ status: "error" });
    }

    origin = "http://localhost:3000";
    signInWithOAuth.mockResolvedValue({
      data: { url: null },
      error: new AuthApiError("raw message", 500, "unexpected_failure"),
    });
    expect(await startGoogle("/", "es")).toEqual({ status: "error" });
    expect(setCookie).not.toHaveBeenCalled();
  });
});
