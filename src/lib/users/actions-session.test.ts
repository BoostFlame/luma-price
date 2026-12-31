// @vitest-environment node
import { randomUUID } from "node:crypto";

import { AuthRetryableFetchError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { addPerson, setPersonActive, setPersonRole } from "./actions";

// #129: the actions with the real requireAccount and requireAdmin, for someone
// whose session ended or who was deactivated while Users was open.

const getClaims = vi.fn();
const profile = vi.fn();
const signOut = vi.fn();
const rpc = vi.fn();
const serviceClient = vi.fn();
const redirect = vi.fn();
const refresh = vi.fn();

vi.mock("next/cache", () => ({
  io: async () => {},
  refresh: () => refresh(),
}));
vi.mock("@/i18n/navigation", () => ({
  redirect: (target: unknown) => redirect(target),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims, signOut: (options: unknown) => signOut(options) },
    from: () => {
      const builder: Record<string, unknown> = {};
      for (const name of ["select", "eq", "limit"]) {
        builder[name] = () => builder;
      }
      builder.maybeSingle = () => profile();
      return builder;
    },
    rpc: (...args: unknown[]) => rpc(...args),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => serviceClient(),
}));

const OWN_ID = randomUUID();
const OTHER_ID = randomUUID();
const EMAIL = "julia.rojas@tienda.bo";

const me = {
  id: OWN_ID,
  email: "rosa@tienda.bo",
  role: "admin",
  active: true,
};
const claims = { data: { claims: { sub: OWN_ID } }, error: null };

const actions = (locale: "es" | "en") => [
  () => addPerson({ email: EMAIL, role: "admin" }, locale),
  () => setPersonRole({ personId: OTHER_ID, role: "admin" }, locale),
  () => setPersonActive({ personId: OTHER_ID, active: false }, locale),
];

const expectNothingChanged = () => {
  expect(rpc).not.toHaveBeenCalled();
  expect(serviceClient).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  // The real redirect never returns.
  redirect.mockImplementation(() => {
    throw new Error("NEXT_REDIRECT");
  });
  getClaims.mockResolvedValue(claims);
  profile.mockResolvedValue({ data: me, error: null, status: 200 });
  signOut.mockResolvedValue({ error: null });
});

describe("an action whose caller lost access", () => {
  it("addPerson, setPersonRole and setPersonActive answer error, without a redirect or refresh, when the account can't be checked", async () => {
    const failures = [
      // The login service can't be reached.
      () =>
        getClaims.mockResolvedValue({
          data: null,
          error: new AuthRetryableFetchError("offline", 0),
        }),
      // The account can't be read.
      () => {
        getClaims.mockResolvedValue(claims);
        profile.mockResolvedValue({
          data: null,
          error: { code: "XX000" },
          status: 500,
        });
      },
    ];

    for (const fail of failures) {
      fail();
      for (const run of actions("es")) {
        await expect(run()).resolves.toEqual({ status: "error" });
      }
    }
    expect(redirect).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
    expectNothingChanged();
  });

  it("a deactivated Admin's save ends this device's session, then redirects to sign in with the deactivated reason, even when ending the session fails", async () => {
    profile.mockResolvedValue({
      data: { ...me, active: false },
      error: null,
      status: 200,
    });

    for (const error of [null, { code: "unexpected_failure" }]) {
      signOut.mockResolvedValue({ error });
      for (const run of actions("es")) {
        signOut.mockClear();
        redirect.mockClear();

        await expect(run()).rejects.toThrow("NEXT_REDIRECT");

        expect(signOut).toHaveBeenCalledWith({ scope: "local" });
        expect(redirect).toHaveBeenCalledWith({
          href: "/sign-in?reason=deactivated",
          locale: "es",
        });
        expect(signOut.mock.invocationCallOrder[0]).toBeLessThan(
          redirect.mock.invocationCallOrder[0],
        );
      }
    }
    expectNothingChanged();
  });

  it("a signed-out visitor's save redirects to sign in with next=/users in the language sent", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });

    for (const locale of ["es", "en"] as const) {
      for (const run of actions(locale)) {
        redirect.mockClear();

        await expect(run()).rejects.toThrow("NEXT_REDIRECT");

        expect(redirect).toHaveBeenCalledWith({
          href: "/sign-in?next=%2Fusers",
          locale,
        });
      }
    }
    expectNothingChanged();
  });
});
