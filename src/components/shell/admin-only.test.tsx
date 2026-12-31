// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AdminOnly } from "./admin-only";

const requireAccount = vi.fn();
const redirect = vi.fn();

vi.mock("@/lib/auth/account", () => ({
  requireAccount: (locale: string) => requireAccount(locale),
}));
vi.mock("@/i18n/navigation", () => ({
  redirect: (target: unknown) => redirect(target),
}));

const content = <p>admin content</p>;
const account = (role: "admin" | "helper", active = true) => ({
  email: "a@tienda.bo",
  role,
  active,
});

beforeEach(() => {
  vi.resetAllMocks();
  // The real redirect never returns.
  redirect.mockImplementation(() => {
    throw new Error("NEXT_REDIRECT");
  });
});

describe("AdminOnly", () => {
  it("AdminOnly redirects a Helper to /admins-only and returns the content only to an active Admin", async () => {
    const run = () => AdminOnly({ locale: "en", children: content });

    requireAccount.mockResolvedValue(account("admin"));
    expect(await run()).toBe(content);
    expect(requireAccount).toHaveBeenCalledWith("en");
    expect(redirect).not.toHaveBeenCalled();

    for (const refused of [account("helper"), account("admin", false)]) {
      redirect.mockClear();
      requireAccount.mockResolvedValue(refused);
      await expect(run()).rejects.toThrow("NEXT_REDIRECT");
      expect(redirect).toHaveBeenCalledWith({
        href: "/admins-only",
        locale: "en",
      });
    }
  });
});
