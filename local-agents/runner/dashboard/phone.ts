import { randomBytes } from "node:crypto";
import { accessSync, constants } from "node:fs";
import { request } from "node:http";

import { exec, ToolError } from "../exec.ts";
import type { Store } from "../store.ts";
import type { Keys } from "./keys.ts";

/** The one address besides 127.0.0.1 that may open the dashboard. */
export type Phone = {
  /** This Mac's name in the project owner's Tailscale network, ending in `.ts.net`. */
  host: string;
  /** The project owner's Tailscale login. A request with another one is refused. */
  login: string;
  /** Part of every phone's cookie, so turning phone access off signs all of them out. */
  id: string;
};
/** Read from the saved state for each request, never from the request. */
export function savedPhone(store: Store): Phone | null {
  const saved = store.meta("phone");
  return saved ? (JSON.parse(saved) as Phone) : null;
}

const PLACES = [
  "/usr/local/bin/tailscale",
  "/opt/homebrew/bin/tailscale",
  "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
];
const FUNNEL =
  "Tailscale Funnel is on for this Mac, and Funnel makes addresses public. Turn it off with `tailscale funnel reset`, then run this again. Nothing was opened";
const TAKEN =
  "Tailscale already uses this Mac's private address for something else. Look with `tailscale serve status`. Nothing was changed";

/** Runs Tailscale's own command and returns what it printed. */
async function tailscale(...args: string[]): Promise<string> {
  const chosen = process.env.LUMA_TAILSCALE;
  const file = (chosen ? [chosen] : PLACES).find((place) => {
    try {
      accessSync(place, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
  if (!file)
    throw new ToolError(
      'Tailscale isn\'t installed on this Mac. The steps are in docs/workflow/local-agents.md, under "On your phone"',
    );
  const { code, stdout, stderr } = await exec(file, args, {
    // Without this, the program inside the Mac app can open its window instead.
    env: { ...process.env, TAILSCALE_BE_CLI: "1" },
    timeoutMs: 60_000,
  });
  if (code !== 0)
    throw new ToolError(
      `Tailscale said: ${`${stderr}\n${stdout}`.trim().slice(-600) || "nothing"}`,
    );
  return stdout;
}

type Status = {
  BackendState?: string;
  CertDomains?: string[] | null;
  Self?: { DNSName?: string; UserID?: string; Tags?: string[] | null };
  User?: Record<string, { LoginName?: string }> | null;
};
/** This Mac's private name and whose it is, or what the project owner has to do first. */
async function whoAmI(): Promise<{ host: string; login: string }> {
  // User numbers can be too big for JavaScript, so they are read as text.
  const status = JSON.parse(
    (await tailscale("status", "--json")).replace(
      /"UserID":\s*(\d+)/g,
      '"UserID":"$1"',
    ),
  ) as Status;
  if (status.BackendState !== "Running")
    throw new ToolError(
      "Tailscale isn't connected on this Mac. Open the Tailscale app, sign in and turn it on, then run this again",
    );
  const self = status.Self ?? {};
  if (self.Tags?.length)
    throw new ToolError(
      "This Mac has a tag in Tailscale, so it belongs to no person. Remove the tag in Tailscale's admin page, then run this again",
    );
  const host = (self.DNSName ?? "").replace(/\.$/, "").toLowerCase();
  const login = status.User?.[self.UserID ?? ""]?.LoginName ?? "";
  if (!/^([a-z\d-]+\.)+ts\.net$/.test(host) || !/^[!-+\--~]+$/.test(login))
    throw new ToolError(
      "Tailscale gave no address or login that this can use. Is MagicDNS on, in its admin page under DNS?",
    );
  if (!status.CertDomains?.includes(host))
    throw new ToolError(
      `HTTPS is off in your Tailscale network. First give this Mac a name that says nothing about you, because HTTPS makes it public. It is now: ${host}\nThen, in Tailscale's admin page under DNS, turn on HTTPS Certificates and run this again`,
    );
  return { host, login };
}

type Serve = {
  TCP?: Record<string, unknown> | null;
  Web?: Record<
    string,
    { Handlers?: Record<string, { Proxy?: string }> | null }
  > | null;
  AllowFunnel?: Record<string, boolean> | null;
  Foreground?: Record<string, Serve> | null;
};
/** What Tailscale shows of this Mac: whether any of it is public, and who has the private address. */
async function shared(target: string) {
  const answer = JSON.parse(
    (await tailscale("serve", "status", "--json")).trim() || "null",
  ) as Serve | null;
  const all = (serve: Serve): Serve[] => [
    serve,
    ...Object.values(serve.Foreground ?? {}).flatMap(all),
  ];
  const parts = all(answer ?? {});
  const sites = parts
    .flatMap((p) => Object.entries(p.Web ?? {}))
    .filter(([at]) => at.endsWith(":443"));
  const used = parts.some((p) => p.TCP?.["443"]) || sites.length > 0;
  const ours =
    sites.length > 0 &&
    sites.every(([, site]) => {
      const handlers = Object.entries(site.Handlers ?? {});
      return (
        handlers.length === 1 &&
        handlers[0]?.[0] === "/" &&
        handlers[0][1].Proxy === target
      );
    });
  return {
    funnel: parts.some((p) => Object.values(p.AllowFunnel ?? {}).some(Boolean)),
    door: !used ? "free" : ours ? "ours" : "other",
    hosts: sites.map(([at]) => at.slice(0, -":443".length)),
  } as const;
}

/** How the dashboard that is on answers this address. Zero when it is off. */
const ask = (port: number, headers: Record<string, string>) =>
  new Promise<number>((resolve) => {
    const sent = request(
      { host: "127.0.0.1", port, path: "/style.css", headers, timeout: 5000 },
      (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      },
    );
    sent.on("error", () => resolve(0));
    sent.on("timeout", () => sent.destroy());
    sent.end();
  });

/** Opens the private address, and makes a link that signs one phone in. */
export async function phoneOn({
  store,
  keys,
  port,
  target,
  confirm,
}: {
  store: Store;
  keys: Keys;
  port: number;
  /** What Tailscale passes requests on to: the dashboard on this Mac. */
  target: string;
  confirm: (question: string) => Promise<boolean>;
}): Promise<{ link: string }> {
  if (!(await ask(port, { host: `127.0.0.1:${port}` })))
    throw new ToolError(
      "The dashboard is off. Start it with: luma dashboard, or with the Mac: luma login on",
    );
  const { host, login } = await whoAmI();
  const before = await shared(target);
  if (before.funnel) throw new ToolError(FUNNEL);
  if (before.door === "other") throw new ToolError(TAKEN);

  const old = store.meta("phone");
  const saved = savedPhone(store);
  if (
    saved?.host !== host &&
    !(await confirm(
      `The dashboard's address will be https://${host}\nOnly your own Tailscale devices can open it, but its name goes into public lists of certificates and stays there. If it says something about you, answer no and rename this Mac in Tailscale's admin page first.\nUse this name?`,
    ))
  )
    throw new ToolError("Nothing was changed.");
  try {
    const same = saved?.host === host && saved.login === login;
    const id = same ? saved.id : randomBytes(16).toString("base64url");
    store.setMeta("phone", JSON.stringify({ host, login, id }));
    if ((await ask(port, { host, "tailscale-user-login": login })) !== 200)
      throw new ToolError(
        "The dashboard that is on is an older version. Stop it and start it again, then run this again",
      );
    await tailscale("serve", "--bg", "--https=443", target);
    const after = await shared(target);
    if (after.funnel || after.door !== "ours" || !after.hosts.includes(host)) {
      await tailscale("serve", "--https=443", "off");
      throw new ToolError(
        after.funnel ? FUNNEL : "Tailscale didn't open the address",
      );
    }
  } catch (error) {
    store.setMeta("phone", old);
    throw error;
  }
  return { link: `https://${host}/enter?code=${keys.phoneCode(store)}` };
}

/** Signs every phone out, then closes the address. The first part never needs Tailscale. */
export async function phoneOff(store: Store, target: string): Promise<void> {
  store.setMeta("phone", null);
  store.setMeta("phone_code", null);
  const still =
    "The dashboard no longer accepts any phone, but Tailscale may still have the address";
  try {
    if ((await shared(target)).door !== "ours") return;
    await tailscale("serve", "--https=443", "off");
  } catch (error) {
    throw new ToolError(
      `${still}. ${error instanceof Error ? error.message : ""}`,
    );
  }
  if ((await shared(target)).door === "ours")
    throw new ToolError(
      `${still}. If you use Tailscale Serve for nothing else, close it with: tailscale serve reset`,
    );
}
