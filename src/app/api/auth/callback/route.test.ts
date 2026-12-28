// @vitest-environment node
import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "./route";

const auth = {
  exchangeCodeForSession: vi.fn(),
  signOut: vi.fn(),
  updateUser: vi.fn(),
};
const table = {
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  upsert: vi.fn(),
  delete: vi.fn(),
};
const profile = vi.fn();
const from = vi.fn();
const rpc = vi.fn();
const redirect = vi.fn();
let saved: string | undefined;

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth, from, rpc }),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "google-sign-in" && saved !== undefined
        ? { name, value: saved }
        : undefined,
    set: vi.fn(),
    delete: vi.fn(),
  }),
}));
vi.mock("@/i18n/navigation", () => ({
  redirect: (target: unknown) => redirect(target),
}));

type Target = {
  locale: string;
  href: string | { pathname: string; query?: Record<string, string> };
};

const wanted = (next: string, locale = "en") =>
  JSON.stringify({ next, locale });

/** Calls the route and returns where it redirected to. */
async function run(search = "?code=abc"): Promise<Target> {
  redirect.mockClear();
  const request = new NextRequest(
    `http://localhost:3000/api/auth/callback${search}`,
    saved === undefined
      ? undefined
      : {
          headers: { cookie: `google-sign-in=${encodeURIComponent(saved)}` },
        },
  );
  await expect(GET(request)).rejects.toThrow("NEXT_REDIRECT");
  expect(redirect).toHaveBeenCalledTimes(1);
  return redirect.mock.calls[0][0];
}

/** A redirect to sign in, however its address was written. */
function signInTarget({ href, locale }: Target) {
  if (typeof href !== "string") {
    return { locale, path: href.pathname, query: { ...href.query } };
  }
  const url = new URL(href, "http://internal");
  return {
    locale,
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
  };
}

const signInWith = (reason: string, next?: string, locale = "en") => ({
  locale,
  path: "/sign-in",
  query: next ? { reason, next } : { reason },
});

const exchanged = {
  data: { user: { id: "u1" }, session: {} },
  error: null,
};
const failed = (error: Error) => ({
  data: { user: null, session: null },
  error,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  redirect.mockImplementation(() => {
    throw new Error("NEXT_REDIRECT");
  });
  from.mockReturnValue(table);
  table.select.mockReturnValue({ eq: () => ({ maybeSingle: profile }) });
  auth.exchangeCodeForSession.mockResolvedValue(exchanged);
  profile.mockResolvedValue({ data: { active: true }, error: null });
  saved = wanted("/products?x=1");
});

describe("GET /api/auth/callback", () => {
  it("exchanges the code and redirects an active account to the wanted page in its language", async () => {
    expect(await run()).toEqual({ href: "/products?x=1", locale: "en" });
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith("abc");
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  // AC-1 role test: signing in changes nothing about the account.
  it("only reads the profile and never writes to it", async () => {
    await run();
    expect(from).toHaveBeenCalledWith("profiles");
    expect(table.select).toHaveBeenCalled();
    for (const write of [
      table.insert,
      table.update,
      table.upsert,
      table.delete,
      rpc,
      auth.updateUser,
    ]) {
      expect(write).not.toHaveBeenCalled();
    }
  });

  it("goes home when the cookie is missing, broken or names another site", async () => {
    for (const value of [undefined, "not json"]) {
      saved = value;
      expect(await run()).toEqual({ href: "/", locale: "es" });
    }
    for (const next of ["https://example.com", "//example.com"]) {
      saved = wanted(next);
      expect(await run()).toEqual({ href: "/", locale: "en" });
    }
  });

  // AC-3 role test: neither role gets in once deactivated.
  it("refuses a deactivated or missing profile, closes the session and redirects with reason=refused", async () => {
    for (const data of [
      { role: "admin", active: false },
      { role: "helper", active: false },
      null,
    ]) {
      auth.signOut.mockClear();
      profile.mockResolvedValue({ data, error: null });
      expect(signInTarget(await run())).toEqual(
        signInWith("refused", "/products?x=1"),
      );
      expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    }
  });

  it("answers a missing or refused code with unfinished, a rate limit with many and a network failure with unavailable", async () => {
    const next = "/products?x=1";
    expect(signInTarget(await run(""))).toEqual(signInWith("unfinished", next));
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();

    for (const [error, reason] of [
      [new AuthApiError("raw", 400, "bad_code_verifier"), "unfinished"],
      [new AuthApiError("raw", 429, "over_request_rate_limit"), "many"],
      [new AuthApiError("raw", 500, "unexpected_failure"), "unavailable"],
      [new AuthRetryableFetchError("offline", 0), "unavailable"],
    ] as const) {
      auth.exchangeCodeForSession.mockResolvedValue(failed(error));
      expect(signInTarget(await run())).toEqual(signInWith(reason, next));
    }
    expect(profile).not.toHaveBeenCalled();
  });
});
