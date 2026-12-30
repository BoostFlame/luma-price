// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PasswordGate } from "./password-gate";

const setting = vi.fn();
const redirect = vi.fn();

vi.mock("@/lib/supabase/password-sign-in", () => ({
  passwordSignIn: () => setting(),
}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/i18n/navigation", () => ({
  redirect: (target: unknown) => redirect(target),
}));

const page = <p>reset page</p>;
const run = () => PasswordGate({ locale: "en", children: page });

beforeEach(() => {
  vi.resetAllMocks();
  redirect.mockImplementation(() => {
    throw new Error("NEXT_REDIRECT");
  });
});

describe("PasswordGate", () => {
  it("redirects to sign in when password sign-in is off or unknown, and shows the page when it is on", async () => {
    for (const value of ["off", "unknown"]) {
      redirect.mockClear();
      setting.mockResolvedValue(value);
      await expect(run()).rejects.toThrow("NEXT_REDIRECT");
      expect(redirect).toHaveBeenCalledWith({
        href: "/sign-in",
        locale: "en",
      });
    }

    redirect.mockClear();
    setting.mockResolvedValue("on");
    // Whether it returns the children as they are or wraps them in a fragment.
    const shown = await run();
    const content =
      shown && typeof shown === "object" && "props" in shown
        ? (shown.props as { children: unknown }).children
        : shown;
    expect([shown, content]).toContain(page);
    expect(redirect).not.toHaveBeenCalled();
  });
});
