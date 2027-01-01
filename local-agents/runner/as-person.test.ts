// @vitest-environment node
// The command QA uses to ask the test database something as a sample account.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { claudeArgs } from "./claude.ts";
import {
  asPerson,
  PASSWORD,
  PEOPLE,
  readCommand,
} from "./container/as-person.mjs";

const root = path.resolve(import.meta.dirname, "../..");
type Call = { url: string; init: RequestInit };

/** A stand-in database: signs everyone in, then gives these answers in turn. */
function database(...answers: [status: number, body: unknown][]) {
  const calls: Call[] = [];
  const send = (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (url.includes("/auth/v1/token"))
      return Promise.resolve(Response.json({ access_token: "signed-in" }));
    const [status, body] = answers.shift() ?? [500, null];
    return Promise.resolve(
      new Response(body === null ? null : JSON.stringify(body), { status }),
    );
  };
  return { calls, send: send as typeof fetch };
}
const headers = (call?: Call) => call?.init.headers as Record<string, string>;

describe("what it sends", () => {
  it("signs in as the sample account, with the public key only", async () => {
    const { calls, send } = database([200, [{ id: 1 }]]);

    const said = await asPerson(["helper", "read", "products"], "public", send);

    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      email: PEOPLE.helper,
      password: PASSWORD,
    });
    expect(calls[1]?.url).toBe("http://127.0.0.1:54321/rest/v1/products");
    expect(headers(calls[1])).toMatchObject({
      apikey: "public",
      authorization: "Bearer signed-in",
    });
    expect(said).toContain("helper, read: HTTP 200, 1 row(s)");
  });

  it("signs nobody in for signed-out", async () => {
    const { calls, send } = database([401, { code: "42501" }]);
    const said = await asPerson(
      ["signed-out", "read", "products"],
      "public",
      send,
    );
    expect(calls).toHaveLength(1);
    expect(headers(calls[0])).not.toHaveProperty("authorization");
    expect(said).toContain("signed-out, read: REFUSED (HTTP 401)");
  });

  it("sends numbers, null and text as what they are", () => {
    expect(
      readCommand([
        ...["admin", "add", "products", "name=Arroz = 1 kg"],
        ...["unit_price_cents=9.5", "brand=null", "note="],
      ]),
    ).toMatchObject({
      method: "POST",
      path: "/rest/v1/products",
      body: {
        name: "Arroz = 1 kg",
        unit_price_cents: 9.5,
        brand: null,
        note: "",
      },
    });
    expect(
      readCommand(["admin", "call", "normalize_text", "raw=Azúcar"]),
    ).toMatchObject({
      path: "/rest/v1/rpc/normalize_text",
      body: { raw: "Azúcar" },
    });
  });

  it.each([
    [["owner", "read", "products"]],
    [["toString", "read", "products"]],
    [["admin", "drop", "products"]],
    [["admin", "read", "../../auth/v1/admin/users"]],
    [["admin", "read", "https://example.com"]],
    [["admin", "read", "products?select=id"]],
    [["admin", "change", "products", "unit_price_cents"]],
    [["admin", "change", "products", "id=eq.1"]],
    [["admin", "delete", "products"]],
    [["admin", "add", "products"]],
    [["admin", "add", "products", "name"]],
    [[]],
  ])("refuses a command it doesn't understand: %j", async (args) => {
    const { calls, send } = database();
    await expect(asPerson(args, "public", send)).rejects.toThrow();
    expect(calls).toEqual([]);
  });
});

describe("what it says", () => {
  it("never takes a write for refused when only reading it back was", async () => {
    const { calls, send } = database([403, { code: "42501" }], [201, null]);
    const said = await asPerson(
      ["helper", "add", "products", "name=x"],
      "public",
      send,
    );
    expect(calls).toHaveLength(3);
    expect(said).toContain("ACCEPTED");
    expect(said).not.toContain("REFUSED");
  });

  it("says so when a change or a delete touched nothing", async () => {
    for (const [action, more] of [
      ["change", ["price=1"]],
      ["delete", []],
    ] as const) {
      const { send } = database([200, []]);
      expect(
        await asPerson(
          ["helper", action, "products", "id=eq.1", ...more],
          "public",
          send,
        ),
      ).toContain("0 row(s). Nothing changed");
    }
  });

  it("stops when the account can't sign in, so that isn't read as a refusal", async () => {
    const send = (() =>
      Promise.resolve(Response.json({}, { status: 400 }))) as typeof fetch;
    await expect(
      asPerson(["helper", "read", "products"], "public", send),
    ).rejects.toThrow("couldn't sign in");
  });
});

it("uses the accounts that seed.sql makes", () => {
  const seed = readFileSync(path.join(root, "supabase/seed.sql"), "utf8");
  for (const email of Object.values(PEOPLE).filter((e) => e !== null))
    expect(seed).toContain(`'${email}'`);
  expect(seed).toContain(`crypt('${PASSWORD}'`);
});

it("only QA may use it", () => {
  const allowed = (kind: Parameters<typeof claudeArgs>[0]) => {
    const args = claudeArgs(kind, "{}");
    return args[args.indexOf("--allowedTools") + 1]?.split(",") ?? [];
  };
  expect(allowed("qa")).toContain("Bash(as-person:*)");
  for (const kind of ["build", "security", "code-review", "merge"] as const)
    expect(allowed(kind).join()).not.toContain("as-person");
});
