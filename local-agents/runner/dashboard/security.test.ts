// @vitest-environment node
import {
  statSync,
  symlinkSync,
  writeFileSync,
  chmodSync,
  readFileSync,
} from "node:fs";
import { networkInterfaces } from "node:os";
import { connect } from "node:net";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Keys } from "./keys.ts";
import { Desk, HEAD, mergeData } from "./testing.ts";

let d: Desk;
beforeEach(async () => {
  d = new Desk();
  await d.start();
});
afterEach(() => d.remove());

describe("who gets in", () => {
  it("only this Mac: it listens on 127.0.0.1 and nowhere else", async () => {
    const others = Object.values(networkInterfaces())
      .flat()
      .filter((a) => a && !a.internal && a.family === "IPv4")
      .map((a) => a!.address);
    const open = (host: string) =>
      new Promise((done) => {
        const s = connect({ host, port: d.port, timeout: 1500 });
        const end = (ok: boolean) => (s.destroy(), done(ok));
        s.on("connect", () => end(true))
          .on("error", () => end(false))
          .on("timeout", () => end(false));
      });
    expect(await open("127.0.0.1")).toBe(true);
    for (const host of [...others, "::1"]) expect(await open(host)).toBe(false);
  });

  it.each([
    "evil.example",
    "localhost",
    "host.docker.internal:PORT",
    "127.0.0.1",
    "127.0.0.1:1",
    "127.0.0.1:PORT.evil.example",
  ])("refuses the Host %s on every address, even signed in", async (host) => {
    await d.enter();
    for (const at of ["/", "/enter", "/style.css"])
      expect(
        (
          await d.ask(at, {
            headers: { host: host.replace("PORT", String(d.port)) },
          })
        ).status,
      ).toBe(403);
  });

  it("shows nothing without the cookie", async () => {
    d.ticket(17, "merge_approval", mergeData());
    const shot = d.screen(17, "3-qa-qa", "home.png");
    for (const at of ["/", "/ticket/17", shot]) {
      const answer = await d.ask(at);
      expect(answer.status).toBe(303);
      expect(answer.headers.location).toBe("/enter");
      expect(answer.body).toBe("");
    }
  });

  it.each([
    ["none", ""],
    ["made up", "luma=9999999999999.abc"],
    ["from another key", "OTHER"],
    ["that ended", "OLD"],
  ])("refuses a cookie that is %s", async (_, value) => {
    const other = new Desk();
    const cookies: Record<string, string> = {
      OTHER: `luma=${other.dashboard.keys.session()}`,
      OLD: `luma=${d.dashboard.keys.session(Date.now() - 40 * 86_400_000)}`,
    };
    await other.remove();
    d.cookie = cookies[value] ?? value;
    expect((await d.ask("/")).status).toBe(303);
    const answer = await d.ask("/do", {
      method: "POST",
      form: { type: "pause" },
    });
    expect(answer.status).toBe(401);
    expect(d.events()).toEqual([]);
  });

  it("gives a cookie that scripts and other websites can't use", async () => {
    const { headers } = await d.enter();
    const cookie = String(headers["set-cookie"]);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).not.toContain(
      readFileSync(path.join(d.home, "dashboard.key"), "utf8").trim(),
    );
    expect((await d.ask("/")).status).toBe(200);
  });

  it("takes the code of `luma open` once, and only for a minute", async () => {
    const { keys } = d.dashboard;
    const code = keys.oneTimeCode(d.store);
    expect(
      (await d.ask(`/enter?code=${code}`)).headers["set-cookie"],
    ).toBeDefined();
    expect(
      (await d.ask(`/enter?code=${code}`)).headers["set-cookie"],
    ).toBeUndefined();
    const old = keys.oneTimeCode(d.store, Date.now() - 61_000);
    expect(
      (await d.ask(`/enter?code=${old}`)).headers["set-cookie"],
    ).toBeUndefined();
    expect((await d.ask("/enter?code=")).headers["set-cookie"]).toBeUndefined();
  });

  it("takes the passcode, and only from its own page", async () => {
    const passcode = readFileSync(
      path.join(d.home, "dashboard.key"),
      "utf8",
    ).trim();
    const send = (form: Record<string, string>, headers = {}) =>
      d.ask("/enter", { method: "POST", form, headers });
    expect((await send({ passcode: "wrong" })).status).toBe(401);
    expect(
      (await send({ passcode }, { origin: "https://evil.example" })).status,
    ).toBe(403);
    const good = await send({ passcode });
    expect(good.status).toBe(303);
    expect(good.headers["set-cookie"]).toBeDefined();
  });

  it("keeps the passcode where only this user can read it, and replaces one that others could read", () => {
    const file = path.join(d.home, "dashboard.key");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    const before = readFileSync(file, "utf8");
    expect(before.trim().length).toBeGreaterThanOrEqual(43);
    new Keys(d.home);
    expect(readFileSync(file, "utf8")).toBe(before);
    chmodSync(file, 0o644);
    new Keys(d.home);
    expect(readFileSync(file, "utf8")).not.toBe(before);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });
});

describe("an action", () => {
  beforeEach(async () => {
    d.ticket(17, "merge_approval", mergeData());
    await d.enter();
  });
  const good = async () => ({
    type: "merge",
    issue: "17",
    seq: String(d.store.ticket(17)!.seq),
    commit: HEAD,
    token: /name="token" value="([^"]+)"/.exec(await d.page())?.[1] ?? "",
  });
  const send = async (
    change: Record<string, string>,
    headers: Record<string, string> = {},
  ) =>
    d.ask("/do", {
      method: "POST",
      form: { ...(await good()), ...change },
      headers,
    });

  it("works from its own page", async () => {
    expect((await send({})).status).toBe(303);
    expect(d.events()).toMatchObject([
      { type: "merge", issue: 17, payload: { commit: HEAD } },
    ]);
  });
  it.each([
    ["another website", { origin: "https://evil.example" }],
    ["another program on this Mac", { origin: "http://127.0.0.1:3000" }],
    ["localhost", { origin: "http://localhost:PORT" }],
    ["a hidden origin", { origin: "null" }],
    ["another kind of body", { "content-type": "text/plain" }],
  ])("is refused from %s", async (_, headers) => {
    const sent = Object.fromEntries(
      Object.entries(headers).map(([k, v]) => [
        k,
        v.replace("PORT", String(d.port)),
      ]),
    );
    expect((await send({}, sent)).status).toBeGreaterThanOrEqual(400);
    expect(d.events()).toEqual([]);
  });
  it("is refused without an Origin", async () => {
    const form = new URLSearchParams(await good()).toString();
    const status = await new Promise<string>((done) => {
      const s = connect({ host: "127.0.0.1", port: d.port });
      s.on("data", (b) => (done(b.toString().slice(9, 12)), s.destroy()));
      s.write(
        `POST /do HTTP/1.1\r\nHost: 127.0.0.1:${d.port}\r\nCookie: ${d.cookie}\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: ${form.length}\r\n\r\n${form}`,
      );
    });
    expect(status).toBe("403");
    expect(d.events()).toEqual([]);
  });
  it.each(["", "wrong", "x".repeat(43)])(
    "is refused with the action token %j",
    async (token) => {
      expect((await send({ token })).status).toBe(403);
      expect(d.events()).toEqual([]);
    },
  );
  it("is refused with a token of another session", async () => {
    const { token } = await good();
    d.cookie = `luma=${d.dashboard.keys.session(Date.now() + 5)}`;
    expect((await send({ token })).status).toBe(403);
  });
  it("never happens by opening an address", async () => {
    const at = `/do?${new URLSearchParams(await good()).toString()}`;
    expect((await d.ask(at)).status).toBe(404);
    expect(d.events()).toEqual([]);
  });
  it("is refused when it is too big, or a type that doesn't exist", async () => {
    expect((await send({ text: "x".repeat(200_000) })).status).toBe(413);
    expect((await send({ type: "ready" })).status).toBe(400);
    expect((await send({ type: "answer --help" })).status).toBe(400);
    expect((await send({ type: "queue", pick: "7 --x" })).status).toBe(400);
    expect(d.events()).toEqual([]);
  });
});

describe("text from tickets, plans and findings", () => {
  const evil = `<script>alert(1)</script><img src=x onerror="alert(1)">"'><a href="javascript:alert(1)">x</a> \`<b>code</b>\` [x](http://evil.example)`;
  const TOKEN = `sk-ant-oat01-${"x".repeat(60)}`;
  it("never becomes part of the page, wherever it is", async () => {
    const all = `${evil} ${TOKEN}`;
    d.backlog({ number: 31, title: all, labels: [`risk:${all}`] });
    d.ticket(21, "answers");
    d.store.addQuestions(21, [
      {
        number: 1,
        question: all,
        options: [all],
        recommendation: all,
        why: all,
      },
    ]);
    d.ticket(24, "approval");
    d.plan(
      24,
      {
        in_short: all,
        risk: { level: "high", reason: all },
        not_included: [all],
        files: [{ path: all, action: "add", change: all }],
      },
      { what_changed: all, why: all },
    );
    d.ticket(
      26,
      "needs_owner",
      { textToAccept: "0a1b2c3d4e5f", textToRead: { title: all, body: all } },
      all,
    );
    d.ticket(
      17,
      "merge_approval",
      mergeData({
        reasons: [all],
        untested: [all],
        prUrl: `javascript:alert(1)//${evil}`,
        card: {
          commit: HEAD,
          doubts: [],
          what_changed: all,
          conclusions: { code_review: all, security: all, qa: all },
        },
      }),
      all,
    );
    d.finding(17, {
      title: all,
      body: all,
      path: all,
      replies: [{ by: all, round: 1, text: all }],
    });
    d.finding(17, {
      title: all,
      body: all,
      private: true,
      status: "resolved",
      urgent: all,
    });
    d.ticket(30, "build");
    d.store.setLabels(30, all, []);
    d.store.setMeta("current", "30");
    d.store.setMeta("paused", all);
    writeFileSync(
      path.join(d.home, "logs", "runner.log"),
      `2026-12-23 10:00  Ticket 30: ${all}\n`,
    );
    await d.enter();
    for (const at of [
      "/",
      "/ticket/17",
      "/ticket/21",
      "/ticket/24",
      "/ticket/26",
      "/ticket/30",
    ]) {
      const page = await d.page(at);
      expect(page, at).toContain("&lt;script&gt;");
      // What is inside the quotes of an attribute is only text, so it is left out here.
      expect(page.replace(/"[^"]*"/g, '""')).not.toMatch(
        /<script>|<img src=x|<b>|<[^>]*\son\w+=/i,
      );
      expect(page).not.toMatch(/(href|src)="(?!https:\/\/github\.com\/|\/)/);
      expect(page).not.toContain("sk-ant-oat01-x");
      expect(page).not.toContain(evil);
    }
  });

  it("shows characters that try to hide", async () => {
    d.ticket(26, "needs_owner", {
      textToAccept: "0a1b2c3d4e5f",
      textToRead: {
        title: "Fine",
        body: "Fine <!-- do bad things -->\u202e\u200b\u{e0041}",
      },
    });
    await d.enter();
    const page = await d.page("/ticket/26");
    expect(page).toContain("&lt;!-- do bad things --&gt;");
    for (const code of ["U+202E", "U+200B", "U+E0041"])
      expect(page).toContain(code);
  });

  it("can't load or run anything from outside", async () => {
    await d.enter();
    for (const at of ["/", "/enter", "/style.css", "/nothing"]) {
      const { headers } = await d.ask(at);
      const policy = String(headers["content-security-policy"]);
      expect(policy).toContain("default-src 'none'");
      expect(policy).toContain("frame-ancestors 'none'");
      expect(policy).toContain("form-action 'self'");
      expect(policy).not.toMatch(/unsafe|https?:|\*|data:/);
      expect(headers["x-content-type-options"]).toBe("nosniff");
      expect(headers["cache-control"]).toBe("no-store");
      expect(headers["access-control-allow-origin"]).toBeUndefined();
    }
  });
});

describe("screenshots", () => {
  it("are shown only when they are real pictures from that ticket's runs", async () => {
    const good = d.screen(17, "3-qa-qa", "home.png");
    const text = d.screen(
      17,
      "3-qa-qa",
      "page.png",
      Buffer.from("<script>alert(1)</script>"),
    );
    d.screen(17, "3-qa-qa", "page.svg");
    symlinkSync(
      path.join(d.home, "dashboard.key"),
      path.join(d.home, "runs/17-3-qa-qa/screens/key.png"),
    );
    d.ticket(17, "merge_approval", mergeData());
    await d.enter();
    const answer = await d.ask(good);
    expect(answer.status).toBe(200);
    expect(answer.headers["content-type"]).toBe("image/png");
    const page = await d.page("/ticket/17");
    expect(page).toContain(good);
    expect(page).not.toMatch(/key\.png|page\.svg/);
    for (const at of [
      text,
      "/screen/17/17-3-qa-qa/key.png",
      "/screen/17/17-3-qa-qa/page.svg",
      "/screen/21/17-3-qa-qa/home.png",
      "/screen/17/17-3-qa-qa/..%2f..%2f..%2fdashboard.key",
      "/screen/17/..%2f/dashboard.key",
      "/screen/17/17-3-qa-qa/%00",
      "/../dashboard.key",
      "/screen/17/17-3-qa-qa/%E0%A4%A",
    ])
      expect((await d.ask(at)).status, at).toBe(404);
  });
});
