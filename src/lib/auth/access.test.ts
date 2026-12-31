// @vitest-environment node
import { describe, expect, it } from "vitest";

import { decideAccess, type SessionStatus } from "./access";

const decide = (status: SessionStatus, path: string, search = "") =>
  decideAccess({ status, path, search });

const allow = { type: "allow" };
const to = (address: string, clearSession = false) => ({
  type: "redirect",
  to: address,
  clearSession,
});

const PUBLIC = ["/sign-in", "/reset-password", "/reset-password/new"];
const PROTECTED = ["/", "/reset-password/done", "/algo.txt"];

describe("decideAccess", () => {
  it.each(PUBLIC)("lets a signed-out person open %s", (path) => {
    expect(decide("signed-out", path)).toEqual(allow);
  });

  it("sends a signed-out person to sign in and remembers the page", () => {
    expect(decide("signed-out", "/")).toEqual(to("/sign-in"));
    expect(decide("signed-out", "/algo.txt")).toEqual(
      to("/sign-in?next=%2Falgo.txt"),
    );
    expect(decide("signed-out", "/reset-password/done", "?x=1")).toEqual(
      to("/sign-in?next=%2Freset-password%2Fdone%3Fx%3D1"),
    );
  });

  // #114: Supabase can send a failed Google sign-in to the home address.
  it("sends a signed-out person at / with a Google error to sign in with its reason", () => {
    const refused = "?error=access_denied&error_code=signup_disabled";
    expect(decide("signed-out", "/", refused)).toEqual(
      to("/sign-in?reason=no-access"),
    );
    expect(
      decide(
        "signed-out",
        "/",
        "?error=invalid_request&error_code=bad_oauth_state",
      ),
    ).toEqual(to("/sign-in?reason=unfinished"));
    expect(decide("signed-out", "/algo.txt", refused)).toEqual(
      to(
        `/sign-in?${new URLSearchParams({ next: `/algo.txt${refused}` }).toString()}`,
      ),
    );
  });

  it.each([...PROTECTED, "/reset-password", "/reset-password/new"])(
    "lets an active account open %s",
    (path) => {
      expect(decide("active", path)).toEqual(allow);
    },
  );

  it("skips sign in for an active account", () => {
    expect(decide("active", "/sign-in")).toEqual(to("/"));
    expect(decide("active", "/sign-in", "?next=%2Fa.b")).toEqual(to("/a.b"));
    expect(decide("active", "/sign-in", "?next=%2F%2Fevil.com")).toEqual(
      to("/"),
    );
  });

  it.each([...PROTECTED, "/sign-in"])(
    "refuses a deactivated account on %s and drops its session",
    (path) => {
      expect(decide("inactive", path)).toEqual(
        to("/sign-in?reason=deactivated", true),
      );
    },
  );

  it.each(["/reset-password", "/reset-password/new"])(
    "lets a deactivated account see %s",
    (path) => {
      expect(decide("inactive", path)).toEqual(allow);
    },
  );

  it.each(PUBLIC)("keeps %s open when the check can't be done", (path) => {
    expect(decide("unavailable", path)).toEqual(allow);
  });

  // #129: on Users, the action itself answers a refused person.
  it("lets a server action on /users through for every status, but not an action on another protected page or a normal visit to /users", () => {
    const save = (status: SessionStatus, path: string) =>
      decideAccess({ status, path, search: "", action: true });
    const refused = ["signed-out", "inactive", "unavailable"] as const;

    for (const status of [...refused, "active"] as const) {
      expect(save(status, "/users"), status).toEqual(allow);
    }
    for (const status of refused) {
      for (const path of ["/settings", "/"]) {
        expect(save(status, path).type, `${status} ${path}`).toBe("redirect");
      }
      expect(decide(status, "/users").type, status).toBe("redirect");
    }
  });

  it("refuses a protected page when the check can't be done", () => {
    expect(decide("unavailable", "/")).toEqual(
      to("/sign-in?reason=unavailable"),
    );
    expect(decide("unavailable", "/a.b")).toEqual(
      to("/sign-in?reason=unavailable&next=%2Fa.b"),
    );
  });
});
