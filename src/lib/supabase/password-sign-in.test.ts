// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { passwordSignIn } from "./password-sign-in";

const fetchMock = vi.fn();
const answer =
  (body: unknown, status = 200) =>
  async () =>
    new Response(JSON.stringify(body), { status });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-test-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("passwordSignIn", () => {
  it("answers on, off or unknown from the login service's settings, and asks again every time", async () => {
    fetchMock.mockImplementation(answer({ external: { email: true } }));
    expect(await passwordSignIn()).toBe("on");

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("http://supabase.test/auth/v1/settings");
    expect(new Headers(init.headers).get("apikey")).toBe("anon-test-key");
    expect(init.cache).toBe("no-store");
    expect(init.signal).toBeInstanceOf(AbortSignal);

    fetchMock.mockImplementation(answer({ external: { email: false } }));
    expect(await passwordSignIn()).toBe("off");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    for (const broken of [
      answer({ external: { email: true } }, 500),
      answer({ external: { email: "yes" } }),
      answer({}),
      async () => new Response("not json"),
      async () => {
        throw new TypeError("fetch failed");
      },
    ]) {
      fetchMock.mockImplementation(broken);
      expect(await passwordSignIn()).toBe("unknown");
    }
  });
});
