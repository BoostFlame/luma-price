// @vitest-environment node
// Opening the dashboard from the project owner's phone, with a stand-in for Tailscale.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Logger } from "../log.ts";
import { clean } from "../render.ts";
import { phoneOff, phoneOn, savedPhone } from "./phone.ts";
import { qrCode, qrText } from "./qr.ts";
import { Desk, HEAD, mergeData } from "./testing.ts";

const HOST = "mac-1.made-up.ts.net";
const LOGIN = "owner@example.com";
const TARGET = "http://127.0.0.1:4747";

let d: Desk;
let asked: string[];
type State = Record<string, unknown>;
const file = () => path.join(d.home, "state.json");
const read = () => JSON.parse(readFileSync(file(), "utf8")) as State;
const change = (state: State) =>
  writeFileSync(file(), JSON.stringify({ ...read(), ...state }));
const calls = () => {
  try {
    return readFileSync(path.join(d.home, "calls.log"), "utf8");
  } catch {
    return "";
  }
};
const status = (self: State = {}, more: State = {}) => ({
  BackendState: "Running",
  CertDomains: [HOST],
  Self: { DNSName: `${HOST}.`, UserID: 12, ...self },
  User: { 12: { LoginName: LOGIN } },
  ...more,
});

beforeEach(async () => {
  d = new Desk();
  await d.start();
  asked = [];
  writeFileSync(file(), JSON.stringify({ status: status() }));
  vi.stubEnv(
    "LUMA_TAILSCALE",
    path.join(import.meta.dirname, "../testing/fake-tailscale.mjs"),
  );
  vi.stubEnv("FAKE_TAILSCALE", d.home);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await d.remove();
});

const on = (yes = true) =>
  phoneOn({
    store: d.store,
    keys: d.dashboard.keys,
    port: d.port,
    target: TARGET,
    confirm: (text) => (asked.push(text), Promise.resolve(yes)),
  });
const off = () => phoneOff(d.store, TARGET);
/** What Tailscale Serve sends on for the project owner's own devices. */
const through = (more: Record<string, string> = {}) => ({
  host: HOST,
  "tailscale-user-login": LOGIN,
  "x-forwarded-for": "100.64.0.7",
  "x-forwarded-host": HOST,
  "x-forwarded-proto": "https",
  ...more,
});
const post = (more: Record<string, string> = {}) =>
  through({ origin: `https://${HOST}`, ...more });
const codeOf = (link: string) => new URL(link).searchParams.get("code") ?? "";
/** Signs the phone in with the link, the way the page does. */
async function enter() {
  const { link } = await on();
  const answer = await d.ask("/enter", {
    method: "POST",
    form: { code: codeOf(link) },
    headers: post(),
  });
  d.cookie = String(answer.headers["set-cookie"]).split(";")[0] ?? "";
  return answer;
}

describe("luma phone on", () => {
  it("opens one private address and gives a link that works", async () => {
    const { link } = await on();
    expect(link).toMatch(
      new RegExp(`^https://${HOST}/enter\\?code=[\\w-]{22,}$`),
    );
    expect(savedPhone(d.store)).toMatchObject({ host: HOST, login: LOGIN });
    expect(calls()).toContain(`serve --bg --https=443 ${TARGET}`);
    expect(calls()).not.toMatch(/funnel|reset/);
  });

  it("asks before a name becomes public, and only once for each name", async () => {
    await expect(on(false)).rejects.toThrow(/nothing was changed/i);
    expect(asked[0]).toContain(HOST);
    expect(asked[0]).toMatch(/public/);
    expect(calls()).not.toContain("--bg");
    expect(savedPhone(d.store)).toBeNull();
    await on();
    await on();
    expect(asked).toHaveLength(2);
    change({
      status: status(
        { DNSName: "mac-2.made-up.ts.net." },
        { CertDomains: ["mac-2.made-up.ts.net"] },
      ),
    });
    await on();
    expect(asked).toHaveLength(3);
    expect(savedPhone(d.store)?.host).toBe("mac-2.made-up.ts.net");
  });

  it("keeps a phone signed in when it is run again for another one", async () => {
    await enter();
    await on();
    expect((await d.ask("/", { headers: through() })).status).toBe(200);
  });

  const funnel = { AllowFunnel: { [`${HOST}:8443`]: true } };
  const other = (proxy: string, at = "/") => ({
    TCP: { 443: { HTTPS: true } },
    Web: { [`${HOST}:443`]: { Handlers: { [at]: { Proxy: proxy } } } },
  });
  it.each<[string, State, RegExp]>([
    ["is off", { status: { BackendState: "Stopped" } }, /isn't connected/],
    ["doesn't answer", { broken: true }, /connect to local/],
    [
      "has no HTTPS",
      { status: status({}, { CertDomains: null }) },
      /HTTPS Certificates/,
    ],
    [
      "belongs to no person",
      { status: status({ Tags: ["tag:server"] }) },
      /tag/,
    ],
    [
      "gives an address of another kind",
      {
        status: status(
          { DNSName: "evil.example." },
          { CertDomains: ["evil.example"] },
        ),
      },
      /address/,
    ],
    ["has Funnel on", { serve: funnel }, /Funnel/],
    [
      "has Funnel on in a window",
      { serve: { Foreground: { a: funnel } } },
      /Funnel/,
    ],
    [
      "already shows another program",
      { serve: other("http://127.0.0.1:3000") },
      /something else/,
    ],
    [
      "shows another program next to it",
      { serve: other("http://127.0.0.1:3000", "/other") },
      /something else/,
    ],
    [
      "uses the port for something else",
      { serve: { TCP: { 443: { TCPForward: "127.0.0.1:22" } } } },
      /something else/,
    ],
    ["refuses", { refuse: true }, /not allowed here/],
  ])("changes nothing when Tailscale %s", async (_, state, reason) => {
    change(state);
    const before = read().serve;
    await expect(on()).rejects.toThrow(reason);
    expect(savedPhone(d.store)).toBeNull();
    expect(read().serve).toEqual(before);
  });

  it("says how to get Tailscale when it is missing", async () => {
    vi.stubEnv("LUMA_TAILSCALE", "/nothing/here");
    await expect(on()).rejects.toThrow(/Tailscale isn't installed/);
  });

  it("closes the address again when it turns out to be public", async () => {
    change({ surprise: true });
    await expect(on()).rejects.toThrow(/Funnel/);
    expect(read().serve).toEqual({});
    expect(savedPhone(d.store)).toBeNull();
  });

  it("notices a dashboard that is off or older", async () => {
    await d.dashboard.close();
    await expect(on()).rejects.toThrow(/dashboard is off/i);
    expect(calls()).toBe("");
  });
});

describe("luma phone off", () => {
  it("closes the address and signs the phone out for good", async () => {
    await enter();
    await off();
    expect(read().serve).toEqual({});
    expect((await d.ask("/", { headers: through() })).status).toBe(403);
    await on();
    expect((await d.ask("/", { headers: through() })).status).toBe(303);
  });

  it("refuses the phone even when Tailscale can't be reached", async () => {
    await enter();
    change({ broken: true });
    await expect(off()).rejects.toThrow(/no longer accepts/);
    expect((await d.ask("/", { headers: through() })).status).toBe(403);
  });

  it("says so when the address stays", async () => {
    await on();
    change({ stuck: true });
    await expect(off()).rejects.toThrow(/tailscale serve reset/);
  });

  it("leaves another program's address alone, and is fine with nothing to do", async () => {
    await off();
    const serve = {
      TCP: { 443: { HTTPS: true } },
      Web: {
        [`${HOST}:443`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:1" } } },
      },
    };
    change({ serve });
    await off();
    expect(read().serve).toEqual(serve);
    expect(calls()).not.toContain("off");
  });
});

describe("a request to the phone's address", () => {
  it("is refused until the project owner turns it on", async () => {
    for (const at of ["/", "/enter", "/style.css"])
      expect((await d.ask(at, { headers: through() })).status).toBe(403);
  });

  it.each([
    "MAC-1.made-up.ts.net:443",
    `${HOST}.`,
    `${HOST}:443`,
    `evil.${HOST}`,
    `${HOST}.evil.example`,
    "other.made-up.ts.net",
  ])("is refused for the Host %s, whatever it says about itself", async (h) => {
    await enter();
    const headers = through({ host: h, "x-forwarded-host": HOST });
    expect((await d.ask("/", { headers })).status).toBe(403);
  });

  it.each([
    ["nobody's login", { "tailscale-user-login": "" }],
    ["another person's login", { "tailscale-user-login": "x@example.com" }],
    ["two logins", { "tailscale-user-login": `${LOGIN}, x@example.com` }],
    ["the public internet", { "tailscale-funnel-request": "?1" }],
  ])("is refused with %s, even signed in", async (_, more) => {
    await enter();
    for (const at of ["/", "/enter", "/style.css"])
      expect((await d.ask(at, { headers: through(more) })).status).toBe(403);
  });

  it("is refused without a login at all", async () => {
    await enter();
    expect((await d.ask("/", { headers: { host: HOST } })).status).toBe(403);
  });

  it("isn't let in by the login alone, which any program on the Mac can make up", async () => {
    await on();
    d.ticket(17, "merge_approval", mergeData());
    const page = await d.ask("/ticket/17", { headers: through() });
    expect(page.status).toBe(303);
    expect(page.body).toBe("");
    const answer = await d.ask("/do", {
      method: "POST",
      form: { type: "merge", issue: "17", seq: "2", commit: HEAD },
      headers: post(),
    });
    expect(answer.status).toBe(401);
    expect(d.events()).toEqual([]);
  });

  it.each([
    "http://127.0.0.1:PORT",
    `http://${HOST}`,
    `https://${HOST}:443`,
    "https://evil.example",
    "null",
  ])("can't act from the Origin %s", async (origin) => {
    d.ticket(17, "merge_approval", mergeData());
    await enter();
    const answer = await d.ask("/do", {
      method: "POST",
      form: { type: "pause" },
      headers: post({ origin: origin.replace("PORT", String(d.port)) }),
    });
    expect(answer.status).toBe(403);
    expect(d.events()).toEqual([]);
  });

  it("can't pass for a request from this Mac", async () => {
    await d.enter();
    const host = `127.0.0.1:${d.port}`;
    expect((await d.ask("/", { headers: { host } })).status).toBe(200);
    for (const name of [
      "x-forwarded-for",
      "forwarded",
      "tailscale-user-login",
      "tailscale-funnel-request",
    ])
      expect(
        (await d.ask("/", { headers: { host, [name]: "x" } })).status,
        name,
      ).toBe(403);
  });
});

describe("signing the phone in", () => {
  it("takes the link once, after a tap", async () => {
    const { link } = await on();
    const code = codeOf(link);
    // Opening the link, or a preview of it, uses nothing up.
    for (let i = 0; i < 2; i++) {
      const page = await d.ask(`/enter?code=${code}`, { headers: through() });
      expect(page.status).toBe(200);
      expect(page.headers["set-cookie"]).toBeUndefined();
      expect(page.body).toContain(`name="code" value="${code}"`);
    }
    const send = () =>
      d.ask("/enter", { method: "POST", form: { code }, headers: post() });
    const first = await send();
    expect(first.status).toBe(303);
    const cookie = String(first.headers["set-cookie"]);
    expect(cookie).toMatch(/^__Host-luma=/);
    for (const part of ["Secure", "HttpOnly", "SameSite=Strict", "Path=/"])
      expect(cookie).toContain(part);
    expect(cookie).not.toContain("Domain");
    const second = await send();
    expect(second.status).toBe(401);
    expect(second.headers["set-cookie"]).toBeUndefined();
  });

  it("refuses a link after 5 minutes, and an older one when there is a new one", async () => {
    const { keys } = d.dashboard;
    const send = async (code: string) =>
      (
        await d.ask("/enter", {
          method: "POST",
          form: { code },
          headers: post(),
        })
      ).status;
    await on();
    expect(
      await send(keys.phoneCode(d.store, Date.now() - 5 * 60_000 - 1)),
    ).toBe(401);
    const old = codeOf((await on()).link);
    const fresh = codeOf((await on()).link);
    expect(await send(old)).toBe(401);
    expect(await send(fresh)).toBe(303);
  });

  it("keeps the links of the Mac and the phone apart", async () => {
    const { link } = await on();
    const mac = await d.ask(`/enter?code=${codeOf(link)}`);
    expect(mac.headers["set-cookie"]).toBeUndefined();
    const code = d.dashboard.keys.oneTimeCode(d.store);
    const phone = await d.ask("/enter", {
      method: "POST",
      form: { code },
      headers: post(),
    });
    expect(phone.status).toBe(401);
  });

  it("keeps the cookies of the Mac and the phone apart", async () => {
    await enter();
    const value = d.cookie.split("=")[1] ?? "";
    expect((await d.ask("/", { headers: through() })).status).toBe(200);
    for (const name of ["luma", "__Host-luma"]) {
      d.cookie = `${name}=${value}`;
      expect((await d.ask("/")).status, name).toBe(303);
    }
    await d.enter();
    const mac = d.cookie.split("=")[1] ?? "";
    expect((await d.ask("/")).status).toBe(200);
    for (const name of ["luma", "__Host-luma"]) {
      d.cookie = `${name}=${mac}`;
      expect((await d.ask("/", { headers: through() })).status, name).toBe(303);
    }
  });

  it("takes the passcode too", async () => {
    await on();
    const passcode = readFileSync(path.join(d.home, "dashboard.key"), "utf8");
    const send = (text: string) =>
      d.ask("/enter", {
        method: "POST",
        form: { passcode: text },
        headers: post(),
      });
    expect((await send("wrong")).status).toBe(401);
    expect((await send(passcode)).status).toBe(303);
  });

  it("lets the phone do what the Mac can", async () => {
    d.ticket(17, "merge_approval", mergeData());
    await enter();
    const page = (await d.ask("/", { headers: through() })).body;
    const answer = await d.ask("/do", {
      method: "POST",
      form: {
        type: "merge",
        issue: "17",
        seq: String(d.store.ticket(17)!.seq),
        commit: HEAD,
        token: /name="token" value="([^"]+)"/.exec(page)?.[1] ?? "",
      },
      headers: post(),
    });
    expect(answer.status).toBe(303);
    expect(d.events()).toHaveLength(1);
  });
});

describe("what stays private", () => {
  it("is never on a page, in a post or in the runner's log", async () => {
    await enter();
    for (const at of ["/", "/enter", "/nothing"]) {
      const { body } = await d.ask(at, { headers: through() });
      expect(body).not.toContain(HOST);
      expect(body).not.toContain(LOGIN);
    }
    const text = `See https://${HOST}/ticket/1 or ${HOST.toUpperCase()}, by ${LOGIN.replace("example.com", "gmail.com")} and somebody@github.`;
    const log = new Logger(d.home, true);
    log.say(null, text);
    for (const safe of [
      clean(text),
      readFileSync(path.join(d.home, "logs/runner.log"), "utf8"),
    ]) {
      expect(safe).not.toMatch(/made-up|gmail|somebody/i);
      expect(safe).toContain("See ");
    }
  });
});

describe("the QR code", () => {
  it("is the one a real decoder read", () => {
    // macOS read this one, and one of every size, when the code was written.
    const rows = qrCode("https://mac-1.made-up.ts.net/enter?code=abc").map(
      (row) => row.map((dark) => (dark ? "#" : ".")).join(""),
    );
    expect(rows).toHaveLength(29);
    expect(rows.join("\n")).toMatchSnapshot();
  });

  it("has the size its text needs, and refuses one that is too long", () => {
    for (const [length, size] of [
      [17, 21],
      [18, 25],
      [106, 37],
      [107, 41],
      [230, 53],
    ] as const)
      expect(qrCode("x".repeat(length))).toHaveLength(size);
    expect(() => qrCode("x".repeat(231))).toThrow();
  });

  it("keeps a white edge, which cameras need", () => {
    const lines = qrText("x").split("\n");
    expect(lines).toHaveLength((21 + 8 + 1) / 2);
    expect(lines[0]).not.toMatch(/[█▀▄]/);
  });
});
