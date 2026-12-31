// @vitest-environment node
import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { requestReset, saveNewPassword, signIn, signOut } from "./actions";

const auth = {
  signInWithPassword: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  verifyOtp: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
};
const profile = vi.fn();
const redirect = vi.fn();
const setting = vi.fn();

vi.mock("@/lib/supabase/password-sign-in", () => ({
  passwordSignIn: () => setting(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: profile }) }) }),
  }),
}));
vi.mock("@/i18n/navigation", () => ({
  redirect: (target: unknown) => redirect(target),
}));

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};

const apiError = (status: number, code: string) =>
  new AuthApiError("raw message", status, code);
const networkError = () => new AuthRetryableFetchError("offline", 0);
const user = { data: { user: { id: "u1" } }, error: null };
const failed = (error: Error) => ({ data: { user: null }, error });
const idle = { status: "idle" } as const;

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  setting.mockResolvedValue("on");
  auth.signInWithPassword.mockResolvedValue(user);
  auth.resetPasswordForEmail.mockResolvedValue({ error: null });
  auth.verifyOtp.mockResolvedValue(user);
  auth.updateUser.mockResolvedValue({ error: null });
  profile.mockResolvedValue({ data: { active: true }, error: null });
});

describe("signIn", () => {
  const good = { email: "a@tienda.bo", password: "tienda123", locale: "en" };
  const run = (values = {}) => signIn(idle, form({ ...good, ...values }));

  it("redirects an active account to the page it wanted", async () => {
    await run({ next: "/products?x=1" });
    expect(redirect).toHaveBeenCalledWith({
      href: "/products?x=1",
      locale: "en",
    });
  });

  it("never redirects outside the app", async () => {
    await run({ next: "//example.com", locale: "xx" });
    expect(redirect).toHaveBeenCalledWith({ href: "/", locale: "es" });
  });

  it("checks the fields before calling the login service", async () => {
    expect(await run({ email: "x" })).toEqual({
      status: "invalid",
      errors: { email: "emailInvalid" },
    });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it.each([
    [apiError(400, "invalid_credentials"), "wrong"],
    [apiError(400, "user_banned"), "wrong"],
    [apiError(429, "over_request_rate_limit"), "many"],
    [apiError(500, "unexpected_failure"), "error"],
    [networkError(), "error"],
  ])("answers %s with %s", async (error, status) => {
    auth.signInWithPassword.mockResolvedValue(failed(error));
    expect(await run()).toEqual({ status });
    expect(redirect).not.toHaveBeenCalled();
  });

  // AC-5.4 role test: deactivated or profile-less accounts are refused.
  it.each([[{ active: false }], [null]])(
    "refuses a profile of %j and signs this device out",
    async (data) => {
      profile.mockResolvedValue({ data, error: null });
      expect(await run()).toEqual({ status: "deactivated" });
      expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
      expect(redirect).not.toHaveBeenCalled();
    },
  );

  it("refuses entry when the profile can't be read", async () => {
    profile.mockResolvedValue({ data: null, error: { code: "x" } });
    expect(await run()).toEqual({ status: "error" });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});

describe("requestReset", () => {
  const run = () => requestReset(idle, form({ email: " A@Tienda.bo " }));
  const sent = { status: "sent", email: "a@tienda.bo" };

  it("says the link was sent", async () => {
    expect(await run()).toEqual(sent);
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith("a@tienda.bo");
  });

  it.each([
    apiError(500, "unexpected_failure"),
    apiError(429, "over_email_send_rate_limit"),
  ])("gives the same answer when %s, to hide who exists", async (error) => {
    auth.resetPasswordForEmail.mockResolvedValue({ error });
    expect(await run()).toEqual(sent);
  });

  it.each([networkError(), apiError(429, "over_request_rate_limit")])(
    "shows an error for %s",
    async (error) => {
      auth.resetPasswordForEmail.mockResolvedValue({ error });
      expect(await run()).toEqual({ status: "error" });
    },
  );
});

// #114: email and password sign-in is a backup that is off by default.
describe("while password sign-in is off or unknown", () => {
  const signInForm = (values: Record<string, string> = {}) =>
    form({
      email: "a@tienda.bo",
      password: "tienda123",
      locale: "en",
      ...values,
    });
  const resetForm = () => form({ email: "a@tienda.bo", locale: "en" });
  const newPasswordForm = () =>
    form({
      password: "nueva-clave",
      repeat: "nueva-clave",
      token_hash: "abc",
      locale: "en",
    });
  const toSignIn = { href: "/sign-in", locale: "en" };

  const expectNoLoginCalls = () => {
    for (const call of Object.values(auth)) expect(call).not.toHaveBeenCalled();
  };

  // The real redirect never returns.
  const redirects = () =>
    redirect.mockImplementation(() => {
      throw new Error("NEXT_REDIRECT");
    });

  it("with password sign-in off, signIn never sends the password and redirects to sign in", async () => {
    redirects();
    setting.mockResolvedValue("off");

    await expect(signIn(idle, signInForm())).rejects.toThrow("NEXT_REDIRECT");
    expectNoLoginCalls();
    expect(redirect).toHaveBeenLastCalledWith(toSignIn);

    await expect(
      signIn(idle, signInForm({ next: "/products" })),
    ).rejects.toThrow("NEXT_REDIRECT");
    expectNoLoginCalls();
    expect(redirect).toHaveBeenLastCalledWith({
      href: "/sign-in?next=%2Fproducts",
      locale: "en",
    });
  });

  it("treats email_provider_disabled from the login service as off", async () => {
    redirects();
    auth.signInWithPassword.mockResolvedValue(
      failed(apiError(422, "email_provider_disabled")),
    );

    await expect(signIn(idle, signInForm())).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith(toSignIn);
  });

  it("with password sign-in off, requestReset and saveNewPassword call nothing and redirect to sign in", async () => {
    redirects();
    setting.mockResolvedValue("off");

    for (const run of [
      () => requestReset(idle, resetForm()),
      () => saveNewPassword(idle, newPasswordForm()),
    ]) {
      redirect.mockClear();
      await expect(run()).rejects.toThrow("NEXT_REDIRECT");
      expect(redirect).toHaveBeenCalledWith(toSignIn);
    }
    expectNoLoginCalls();
  });

  it("signIn answers error and calls nothing when the setting is unknown", async () => {
    setting.mockResolvedValue("unknown");
    expect(await signIn(idle, signInForm())).toEqual({ status: "error" });
    expectNoLoginCalls();
  });

  it("requestReset answers error and calls nothing when the setting is unknown", async () => {
    setting.mockResolvedValue("unknown");
    expect(await requestReset(idle, resetForm())).toEqual({ status: "error" });
    expectNoLoginCalls();
  });

  it("saveNewPassword answers error and calls nothing when the setting is unknown", async () => {
    setting.mockResolvedValue("unknown");
    expect(await saveNewPassword(idle, newPasswordForm())).toEqual({
      status: "error",
    });
    expectNoLoginCalls();
  });
});

describe("signOut", () => {
  it("signOut ends only this device's session and redirects to sign in in the current language", async () => {
    // The real redirect never returns.
    redirect.mockImplementation(() => {
      throw new Error("NEXT_REDIRECT");
    });
    auth.signOut.mockResolvedValue({ error: null });

    await expect(signOut("en")).rejects.toThrow("NEXT_REDIRECT");
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(redirect).toHaveBeenLastCalledWith({
      href: "/sign-in",
      locale: "en",
    });

    await expect(signOut("xx")).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenLastCalledWith({
      href: "/sign-in",
      locale: "es",
    });
  });

  it("signOut answers error and doesn't redirect when the login service returns an error or throws", async () => {
    auth.signOut.mockResolvedValue({
      error: apiError(500, "unexpected_failure"),
    });
    expect(await signOut("es")).toEqual({ status: "error" });

    auth.signOut.mockRejectedValue(networkError());
    expect(await signOut("es")).toEqual({ status: "error" });

    expect(redirect).not.toHaveBeenCalled();
    // Only the code is logged, never the login service's message.
    const logged = vi.mocked(console.error).mock.calls.flat().map(String);
    expect(logged.join(" ")).not.toContain("raw message");
  });
});

describe("saveNewPassword", () => {
  const good = {
    password: "nueva-clave",
    repeat: "nueva-clave",
    token_hash: "abc",
    locale: "es",
  };
  const run = (values = {}) =>
    saveNewPassword(idle, form({ ...good, ...values }));
  const saved = { href: "/reset-password/done", locale: "es" };

  it("saves the password and goes to the saved page", async () => {
    await run();
    expect(auth.verifyOtp).toHaveBeenCalledWith({
      type: "recovery",
      token_hash: "abc",
    });
    expect(auth.updateUser).toHaveBeenCalledWith({ password: "nueva-clave" });
    expect(redirect).toHaveBeenCalledWith(saved);
  });

  it("doesn't use up the link for a bad password", async () => {
    expect(await run({ repeat: "otra" })).toMatchObject({ status: "invalid" });
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });

  it.each([
    [apiError(403, "otp_expired"), "expired"],
    [apiError(429, "over_request_rate_limit"), "error"],
    [networkError(), "error"],
  ])("answers %s with %s", async (error, status) => {
    auth.verifyOtp.mockResolvedValue(failed(error));
    expect(await run()).toEqual({ status });
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("refuses a deactivated account without changing its password", async () => {
    profile.mockResolvedValue({ data: { active: false }, error: null });
    await run();
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(redirect).toHaveBeenCalledWith({
      href: "/sign-in?reason=deactivated",
      locale: "es",
    });
  });

  it.each(["", "a".repeat(257)])(
    "answers expired for a bad token without asking the login service",
    async (token_hash) => {
      expect(await run({ token_hash })).toEqual({ status: "expired" });
      expect(auth.verifyOtp).not.toHaveBeenCalled();
    },
  );

  it("treats the same password as saved", async () => {
    auth.updateUser.mockResolvedValue({
      error: apiError(422, "same_password"),
    });
    await run();
    expect(redirect).toHaveBeenCalledWith(saved);
  });

  it("signs out and reports another failure", async () => {
    auth.updateUser.mockResolvedValue({
      error: apiError(422, "weak_password"),
    });
    expect(await run()).toEqual({ status: "error" });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});
