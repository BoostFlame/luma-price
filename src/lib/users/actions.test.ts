// @vitest-environment node
import { randomUUID } from "node:crypto";

import { AuthApiError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { addPerson, setPersonActive, setPersonRole } from "./actions";

const requireAccount = vi.fn();
const redirect = vi.fn();
const refresh = vi.fn();
/** Every read or write of a table, by either client. */
const from = vi.fn();
const lookup = vi.fn();
const rpc = vi.fn();
const serviceRpc = vi.fn();
const signOut = vi.fn();
const createUser = vi.fn();
const deleteUser = vi.fn();
const inviteUserByEmail = vi.fn();

/** A query that accepts any filter and answers with what `lookup` says. */
function query() {
  const builder: Record<string, unknown> = {};
  for (const name of ["select", "eq", "ilike", "limit"]) {
    builder[name] = () => builder;
  }
  builder.maybeSingle = () => lookup();
  return builder;
}
const table = (name: string) => {
  from(name);
  return query();
};

vi.mock("@/lib/auth/account", () => ({
  requireAccount: (locale: string) => requireAccount(locale),
}));
vi.mock("@/i18n/navigation", () => ({
  redirect: (target: unknown) => redirect(target),
}));
vi.mock("next/cache", () => ({ refresh: () => refresh() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: table,
    rpc: (...args: unknown[]) => rpc(...args),
    auth: { signOut: (options: unknown) => signOut(options) },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: table,
    rpc: (...args: unknown[]) => serviceRpc(...args),
    auth: { admin: { createUser, deleteUser, inviteUserByEmail } },
  }),
}));

const OWN_ID = randomUUID();
const OTHER_ID = randomUUID();
const NEW_ID = randomUUID();
const EMAIL = "julia.rojas@tienda.bo";

const account = (role: "admin" | "helper", active = true) => ({
  id: OWN_ID,
  email: "rosa@tienda.bo",
  role,
  active,
});

const expectNothingTouched = () => {
  for (const call of [
    from,
    rpc,
    serviceRpc,
    createUser,
    deleteUser,
    inviteUserByEmail,
  ]) {
    expect(call).not.toHaveBeenCalled();
  }
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  // The real redirect never returns.
  redirect.mockImplementation(() => {
    throw new Error("NEXT_REDIRECT");
  });
  requireAccount.mockResolvedValue(account("admin"));
  lookup.mockResolvedValue({ data: null, error: null });
  rpc.mockResolvedValue({ data: null, error: null });
  signOut.mockResolvedValue({ error: null });
  createUser.mockResolvedValue({
    data: { user: { id: NEW_ID } },
    error: null,
  });
  deleteUser.mockResolvedValue({ data: {}, error: null });
});

describe("addPerson", () => {
  it("addPerson creates a confirmed account without a password or an invite email, sets the Admin role, and deletes the account again when setting the role fails", async () => {
    expect(
      await addPerson({ email: EMAIL, role: "helper" }, "es"),
    ).toMatchObject({ status: "added", email: EMAIL, role: "helper" });
    expect(createUser).toHaveBeenCalledTimes(1);
    expect(createUser).toHaveBeenCalledWith({
      email: EMAIL,
      email_confirm: true,
    });
    expect(rpc).not.toHaveBeenCalled();

    expect(
      await addPerson({ email: EMAIL, role: "admin" }, "es"),
    ).toMatchObject({ status: "added", email: EMAIL, role: "admin" });
    expect(createUser).toHaveBeenLastCalledWith({
      email: EMAIL,
      email_confirm: true,
    });
    // With the Admin's own session, not the service-role key.
    expect(rpc).toHaveBeenCalledWith("set_person_role", {
      person_id: NEW_ID,
      new_role: "admin",
    });
    expect(serviceRpc).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();

    rpc.mockResolvedValue({ data: null, error: { code: "XX000" } });
    expect(
      await addPerson({ email: EMAIL, role: "admin" }, "es"),
    ).toMatchObject({ status: "error" });
    expect(deleteUser).toHaveBeenCalledWith(NEW_ID);
    expect(inviteUserByEmail).not.toHaveBeenCalled();
  });

  it("addPerson creates nothing for an invalid email or one already on the list, and also answers duplicate when the login service says email_exists", async () => {
    expect(
      await addPerson({ email: "julia.rojas@", role: "helper" }, "es"),
    ).toMatchObject({ status: "invalid" });
    expect(createUser).not.toHaveBeenCalled();

    lookup.mockResolvedValue({
      data: { id: OTHER_ID, active: false },
      error: null,
    });
    expect(
      await addPerson({ email: "Julia.Rojas@Tienda.bo", role: "admin" }, "es"),
    ).toMatchObject({ status: "duplicate", personId: OTHER_ID, active: false });
    expect(createUser).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();

    lookup.mockResolvedValue({ data: null, error: null });
    createUser.mockResolvedValue({
      data: { user: null },
      error: new AuthApiError("raw message", 422, "email_exists"),
    });
    expect(
      await addPerson({ email: EMAIL, role: "admin" }, "es"),
    ).toMatchObject({ status: "duplicate" });
    expect(rpc).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });
});

describe("setPersonRole and setPersonActive", () => {
  it("setPersonRole and setPersonActive answer last-admin when the database refuses with LP001", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "LP001" } });

    expect(
      await setPersonRole({ personId: OTHER_ID, role: "helper" }, "es"),
    ).toMatchObject({ status: "last-admin" });
    expect(rpc).toHaveBeenLastCalledWith("set_person_role", {
      person_id: OTHER_ID,
      new_role: "helper",
    });

    expect(
      await setPersonActive({ personId: OTHER_ID, active: false }, "es"),
    ).toMatchObject({ status: "last-admin" });
    expect(rpc).toHaveBeenLastCalledWith("set_person_active", {
      person_id: OTHER_ID,
      new_active: false,
    });
    expect(signOut).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });
});

describe("who may call the actions", () => {
  it("a Helper, a deactivated Admin and a signed-out visitor are refused by addPerson, setPersonRole and setPersonActive before anything is read or written", async () => {
    const actions = [
      () => addPerson({ email: EMAIL, role: "admin" }, "es"),
      () => setPersonRole({ personId: OTHER_ID, role: "admin" }, "es"),
      () => setPersonActive({ personId: OTHER_ID, active: false }, "es"),
    ];
    const visitors = [
      () => requireAccount.mockResolvedValue(account("helper")),
      () => requireAccount.mockResolvedValue(account("admin", false)),
      // requireAccount sends a signed-out visitor to sign in by itself.
      () =>
        requireAccount.mockRejectedValue(new Error("NEXT_REDIRECT sign-in")),
    ];

    for (const visit of visitors) {
      visit();
      for (const run of actions) {
        await expect(run()).rejects.toThrow("NEXT_REDIRECT");
      }
    }
    expectNothingTouched();
  });

  // Without it the app keeps the Admin menu on the admins-only page.
  it("an action refusing someone who is no longer an Admin reloads the app around the admins-only page", async () => {
    requireAccount.mockResolvedValue(account("helper"));

    for (const run of [
      () => addPerson({ email: EMAIL, role: "admin" }, "es"),
      () => setPersonRole({ personId: OTHER_ID, role: "admin" }, "es"),
      () => setPersonActive({ personId: OTHER_ID, active: true }, "es"),
    ]) {
      refresh.mockClear();
      await expect(run()).rejects.toThrow("NEXT_REDIRECT");
      expect(refresh).toHaveBeenCalled();
    }
  });
});
