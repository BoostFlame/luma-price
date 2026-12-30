// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import { requireAccount } from "./account";

const getClaims = vi.fn();
const profile = vi.fn();
const eq = vi.fn();
const redirect = vi.fn();
const io = vi.fn();

vi.mock("next/cache", () => ({ io: () => io() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims },
    from: () => ({
      select: () => ({
        eq: (column: string, value: string) => {
          eq(column, value);
          return { maybeSingle: profile, single: profile };
        },
      }),
    }),
  }),
}));
vi.mock("@/i18n/navigation", () => ({
  redirect: (target: unknown) => redirect(target),
}));

const person = { email: "ayudante@tienda.bo", role: "helper", active: true };
const signedIn = { data: { claims: { sub: "u1" } }, error: null };

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  // The real redirect never returns.
  redirect.mockImplementation(() => {
    throw new Error("NEXT_REDIRECT");
  });
  getClaims.mockResolvedValue(signedIn);
  profile.mockResolvedValue({ data: person, error: null });
});

describe("requireAccount", () => {
  it("requireAccount returns the active account's email and role, and sends signed-out, deactivated and unreadable accounts to sign in with the right reason", async () => {
    expect(await requireAccount("en")).toEqual(person);
    expect(eq).toHaveBeenCalledWith("id", "u1");
    expect(redirect).not.toHaveBeenCalled();

    const sentTo = async (href: string) => {
      redirect.mockClear();
      await expect(requireAccount("en")).rejects.toThrow("NEXT_REDIRECT");
      expect(redirect).toHaveBeenCalledWith({ href, locale: "en" });
    };

    getClaims.mockResolvedValue({ data: null, error: null });
    await sentTo("/sign-in");
    getClaims.mockResolvedValue(signedIn);

    profile.mockResolvedValue({
      data: { ...person, active: false },
      error: null,
    });
    await sentTo("/sign-in?reason=deactivated");

    profile.mockResolvedValue({ data: null, error: null });
    await sentTo("/sign-in?reason=deactivated");

    profile.mockResolvedValue({ data: null, error: { code: "x" } });
    await sentTo("/sign-in?reason=unavailable");

    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
      person.email,
    );
  });

  it("reads nothing while the page is only being prerendered", async () => {
    // While prerendering, io() never resolves.
    io.mockReturnValue(new Promise(() => {}));

    void requireAccount("en");
    await new Promise((resolve) => setTimeout(resolve));

    expect(getClaims).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });
});
