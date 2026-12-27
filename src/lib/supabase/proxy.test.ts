// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readSession } from "./proxy";

const COOKIE = "sb-localhost-auth-token";

/** A request whose access token has expired, so the proxy has to renew it. */
function expiredRequest() {
  const session = {
    access_token: "old-access",
    refresh_token: "old-refresh",
    expires_at: Math.floor(Date.now() / 1000) - 60,
    user: { id: "u1" },
  };
  const value = Buffer.from(JSON.stringify(session)).toString("base64url");
  return new NextRequest("http://localhost:3000/", {
    headers: { cookie: `${COOKIE}=base64-${value}` },
  });
}

/** Reads the session while the login service answers every renewal like this. */
async function readWhenRenewalAnswers(status: number) {
  vi.stubGlobal("fetch", async () =>
    Response.json({ code: "x", message: "no" }, { status }),
  );
  const request = expiredRequest();
  const reading = readSession(request);
  // The library retries a server error for about half a minute.
  await vi.advanceTimersByTimeAsync(60_000);
  return { session: await reading, request };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("readSession when the renewal fails", () => {
  it.each([429, 500])("keeps the login cookie on a %i", async (status) => {
    const { session, request } = await readWhenRenewalAnswers(status);
    expect(session.status).toBe("unavailable");
    expect(session.cookies).toEqual([]);
    expect(request.cookies.get(COOKIE)?.value).toBeTruthy();
  });

  it("removes the login cookie when the renewal is rejected", async () => {
    const { session } = await readWhenRenewalAnswers(400);
    expect(session.status).toBe("signed-out");
    expect(session.cookies).toMatchObject([{ name: COOKIE, value: "" }]);
  });
});
