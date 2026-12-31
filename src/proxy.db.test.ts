// @vitest-environment node
import { randomUUID } from "node:crypto";

import { createServerClient } from "@supabase/ssr";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createAdminClient } from "@/lib/supabase/admin";

import { config, proxy } from "./proxy";

// Database test: runs only when SUPABASE_DB_TESTS=1 (see connection.db.test.ts).
// The real proxy against the real login service and RLS (#17).
const runDbTests = process.env.SUPABASE_DB_TESTS === "1";

const PASSWORD = `Db-test-${randomUUID()}`;
const ORIGIN = "http://localhost:3000";

type Jar = Map<string, string>;

function client(jar: Jar) {
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
    {
      cookies: {
        getAll: () => [...jar].map(([name, value]) => ({ name, value })),
        setAll: (cookies) => {
          for (const { name, value } of cookies) {
            if (value) jar.set(name, value);
            else jar.delete(name);
          }
        },
      },
    },
  );
}

function open(path: string, jar: Jar = new Map()) {
  const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
  return proxy(
    new NextRequest(`${ORIGIN}${path}`, {
      headers: cookie ? { cookie } : {},
    }),
  );
}

/** What a form on a page sends when it calls a server action. */
function save(path: string, jar: Jar = new Map()) {
  const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
  return proxy(
    new NextRequest(`${ORIGIN}${path}`, {
      method: "POST",
      headers: { "next-action": "test-action", ...(cookie ? { cookie } : {}) },
    }),
  );
}

const location = (response: Response) => {
  const value = response.headers.get("location");
  return value && value.replace(ORIGIN, "");
};

describe("proxy matcher", () => {
  const matches = (path: string) =>
    new RegExp(`^${config.matcher[0]}$`).test(path);

  it("checks every page, dotted ones too", () => {
    for (const path of ["/", "/en", "/a.b", "/apix", "/designs-x"]) {
      expect(matches(path), path).toBe(true);
    }
  });

  it("skips Next internals, API routes and previews", () => {
    for (const path of [
      "/api/x",
      "/_next/static/a.js",
      "/designs/17/index.html",
      "/favicon.ico",
    ]) {
      expect(matches(path), path).toBe(false);
    }
  });
});

describe.skipIf(!runDbTests)("proxy with real accounts", () => {
  const createdIds: string[] = [];
  let service: ReturnType<typeof createAdminClient>;

  beforeAll(() => {
    service = createAdminClient();
  });

  afterAll(async () => {
    for (const id of createdIds) await service.auth.admin.deleteUser(id);
  });

  async function signedIn() {
    const email = `db-test-${randomUUID()}@example.com`;
    const { data, error } = await service.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
    });
    if (error) throw error;
    createdIds.push(data.user.id);

    const jar: Jar = new Map();
    const signIn = await client(jar).auth.signInWithPassword({
      email,
      password: PASSWORD,
    });
    if (signIn.error) throw signIn.error;
    return { id: data.user.id, jar };
  }

  const deactivate = async (id: string) => {
    const { error } = await service
      .from("profiles")
      .update({ active: false })
      .eq("id", id);
    if (error) throw error;
  };

  it("sends a signed-out person to sign in, in their language", async () => {
    expect(location(await open("/"))).toBe("/sign-in");
    expect(location(await open("/en"))).toBe("/en/sign-in");
    expect(location(await open("/en/a.b?x=1"))).toBe(
      "/en/sign-in?next=%2Fa.b%3Fx%3D1",
    );
    expect(location(await open("/sign-in"))).toBeNull();
  });

  it("lets an active account in and skips sign in", async () => {
    const { jar } = await signedIn();
    expect(location(await open("/", jar))).toBeNull();
    expect(location(await open("/en/sign-in", jar))).toBe("/en");
  });

  // AC-5.4 role test: a deactivated account's session is refused.
  it("refuses a deactivated account's session and removes it", async () => {
    const { id, jar } = await signedIn();
    await deactivate(id);

    const response = await open("/en", jar);
    expect(location(response)).toBe("/en/sign-in?reason=deactivated");
    for (const name of jar.keys()) {
      expect(response.headers.get("set-cookie")).toContain(`${name}=;`);
    }
  });

  // #129: on Users the action answers, so the form can follow its redirect.
  it("passes a deactivated or signed-out person's action on /users and /en/users to the action with the session cookie untouched, and still refuses their visit to /users and their action on /settings", async () => {
    const { id, jar } = await signedIn();
    await deactivate(id);

    for (const path of ["/users", "/en/users"]) {
      const response = await save(path, jar);
      expect(location(response), path).toBeNull();
      for (const name of jar.keys()) {
        expect(response.cookies.get(name), path).toBeUndefined();
      }
      expect(location(await save(path)), path).toBeNull();
    }

    expect(location(await open("/users", jar))).toBe(
      "/sign-in?reason=deactivated",
    );
    expect(location(await save("/settings", jar))).toBe(
      "/sign-in?reason=deactivated",
    );
    expect(location(await open("/users"))).toBe("/sign-in?next=%2Fusers");
    expect(location(await save("/settings"))).toBe("/sign-in?next=%2Fsettings");
  });

  // AC-5.7: an expired access token is renewed, with a long-lived cookie.
  it("renews an expired session and keeps the person signed in", async () => {
    const { jar } = await signedIn();
    const [name, value] = [...jar][0];
    const session = JSON.parse(
      Buffer.from(value.replace("base64-", ""), "base64url").toString(),
    );
    session.expires_at = Math.floor(Date.now() / 1000) - 60;
    jar.set(
      name,
      `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`,
    );

    const response = await open("/", jar);
    expect(location(response)).toBeNull();
    const renewed = response.cookies.get(name);
    expect(renewed?.value).toBeTruthy();
    expect(renewed?.value).not.toBe(jar.get(name));
    expect(renewed?.maxAge).toBeGreaterThan(300 * 24 * 60 * 60);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  // Needs a seeded database (docs/development/getting-started.md).
  it.each([
    ["admin@tienda.bo", "admin", true],
    ["ayudante@tienda.bo", "helper", true],
    ["inactiva@tienda.bo", "helper", false],
  ])("can sign in with the seeded %s", async (email, role, active) => {
    const supabase = client(new Map());
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password: "tienda123",
    });
    expect(error).toBeNull();
    const profile = await supabase
      .from("profiles")
      .select("role, active")
      .eq("id", data.user?.id ?? "")
      .single();
    expect(profile.data).toEqual({ role, active });
  });
});
