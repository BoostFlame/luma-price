// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { addPerson } from "./actions";

// #129: a save on Users with an expired access token, through the real Supabase
// client, so what it does to the login cookie is what the phone would get.

const COOKIE = "sb-localhost-auth-token";

const setCookie = vi.fn();
const redirect = vi.fn();
let loginCookie = "";

vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [{ name: COOKIE, value: loginCookie }],
    set: (...args: unknown[]) => setCookie(...args),
  }),
}));
vi.mock("next/cache", () => ({ io: async () => {}, refresh: () => {} }));
vi.mock("@/i18n/navigation", () => ({
  redirect: (target: unknown) => redirect(target),
}));

/** Saves while the login service answers every renewal like this. */
async function saveWhenRenewalAnswers(status: number) {
  vi.stubGlobal("fetch", async () =>
    Response.json({ code: "x", message: "no" }, { status }),
  );
  const saving = addPerson(
    { email: "julia.rojas@tienda.bo", role: "admin" },
    "es",
  ).catch((error: Error) => error.message);
  // The library retries a server error for about half a minute.
  await vi.advanceTimersByTimeAsync(60_000);
  return saving;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  // The real redirect never returns.
  redirect.mockImplementation(() => {
    throw new Error("NEXT_REDIRECT");
  });
  const session = {
    access_token: "old-access",
    refresh_token: "old-refresh",
    expires_at: Math.floor(Date.now() / 1000) - 60,
    user: { id: "u1" },
  };
  const value = Buffer.from(JSON.stringify(session)).toString("base64url");
  loginCookie = `base64-${value}`;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("a save when the session can't be renewed", () => {
  it.each([429, 500])("keeps the login cookie on a %i", async (status) => {
    await expect(saveWhenRenewalAnswers(status)).resolves.toEqual({
      status: "error",
    });
    expect(setCookie).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("removes the login cookie when the renewal is rejected", async () => {
    await expect(saveWhenRenewalAnswers(400)).resolves.toBe("NEXT_REDIRECT");
    expect(setCookie).toHaveBeenCalledWith(COOKIE, "", expect.anything());
    expect(redirect).toHaveBeenCalledWith({
      href: "/sign-in?next=%2Fusers",
      locale: "es",
    });
  });
});
