import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readFileSync,
} from "node:fs";
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import path from "node:path";

import { type Command, readCommand, sendCommand } from "../commands.ts";
import { ToolError } from "../exec.ts";
import type { Store } from "../store.ts";
import { Html } from "./html.ts";
import { Keys } from "./keys.ts";
import {
  enterPage,
  enterPhonePage,
  homePage,
  messagePage,
  ticketPage,
} from "./pages.ts";
import { type Phone, savedPhone } from "./phone.ts";

/** Browsers take a `__Host-` cookie only over HTTPS, and never share it with another address. */
const cookieName = (phone: Phone | null) => (phone ? "__Host-luma" : "luma");
const MAX_FORM = 100_000;
const HEADERS = {
  "content-security-policy": [
    "default-src 'none'",
    "style-src 'self'",
    "script-src 'self'",
    "connect-src 'self'",
    "img-src 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
  ].join("; "),
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "cross-origin-opener-policy": "same-origin",
  "cache-control": "no-store",
};
const FILES: Record<string, string> = {
  "/style.css": "text/css; charset=utf-8",
  "/app.js": "text/javascript; charset=utf-8",
  "/icon.svg": "image/svg+xml",
};

/** Stops a request with this answer. */
class Refusal extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** The project owner's private page. Its buttons send the same commands as `luma`. */
export class Dashboard {
  readonly keys: Keys;
  private readonly home: string;
  private readonly store: Store;
  private readonly waitMs: number;
  /** The address on this Mac. The only other one is the phone's, saved by `luma phone on`. */
  private host = "";
  private readonly server = createServer((request, response) => {
    this.handle(request, response).catch((error: unknown) => {
      if (response.headersSent) return response.destroy();
      if (error instanceof Refusal || error instanceof ToolError)
        return this.page(
          response,
          error instanceof Refusal ? error.status : 400,
          messagePage(error.message),
        );
      console.error(error);
      this.page(response, 500, messagePage("Something went wrong here."));
    });
  });

  constructor(home: string, store: Store, { waitMs = 1500 } = {}) {
    this.home = home;
    this.store = store;
    this.waitMs = waitMs;
    this.keys = new Keys(home);
  }

  /** Only programs on this Mac can connect. Returns the port. */
  listen(port: number): Promise<number> {
    return new Promise((resolve, reject) => {
      this.server.once("error", (error: NodeJS.ErrnoException) =>
        reject(
          error.code === "EADDRINUSE"
            ? new ToolError(
                "The dashboard is already on. Open it with: luma open",
              )
            : error,
        ),
      );
      this.server.listen(port, "127.0.0.1", () => {
        const address = this.server.address();
        const used =
          typeof address === "object" && address ? address.port : port;
        this.host = `127.0.0.1:${used}`;
        resolve(used);
      });
    });
  }
  close(): Promise<void> {
    return new Promise((resolve) => {
      this.server.close(() => resolve());
      this.server.closeAllConnections();
    });
  }

  private async handle(request: IncomingMessage, response: ServerResponse) {
    const { method = "", headers, url = "/" } = request;
    const phone = this.phoneOf(headers);
    const origin = phone ? `https://${phone.host}` : `http://${this.host}`;
    if (headers.origin !== undefined || method === "POST")
      if (headers.origin !== origin)
        throw new Refusal(403, "This request came from somewhere else.");
    if (method !== "GET" && method !== "POST")
      throw new Refusal(405, "That isn't possible here.");
    const [at = "/", query = ""] = url.split("?", 2);
    const asked = new URLSearchParams(query);

    if (method === "GET" && FILES[at]) {
      response.writeHead(200, { ...HEADERS, "content-type": FILES[at] });
      response.end(readFileSync(path.join(import.meta.dirname, at.slice(1))));
      return;
    }
    if (at === "/enter") {
      const code = asked.get("code");
      if (await this.letIn(request, phone, code))
        return this.go(response, "/", {
          phone,
          session: this.keys.session(Date.now(), phone?.id),
        });
      // On a phone the link only shows a button, so a preview of it can't use it up.
      const failed = method === "POST" || (code !== null && !phone);
      return this.page(
        response,
        method === "POST" ? 401 : 200,
        phone
          ? enterPhonePage(failed, failed ? null : code)
          : enterPage(failed),
      );
    }

    const session = cookie(cookieName(phone), headers.cookie);
    if (!this.keys.isSession(session, phone?.id)) {
      if (method === "POST")
        throw new Refusal(
          401,
          `Sign in again: run \`luma ${phone ? "phone on" : "open"}\` on the Mac.`,
        );
      return this.go(response, "/enter");
    }
    if (method === "POST") {
      if (at !== "/do") throw new Refusal(404, "This page doesn't exist.");
      const form = await readForm(request);
      if (!this.keys.isActionToken(form.get("token") ?? "", session))
        throw new Refusal(403, "This page is too old. Open it again.");
      return this.go(response, await this.act(form));
    }

    const view = {
      home: this.home,
      store: this.store,
      token: this.keys.actionToken(session),
      said: this.said(asked.get("said")),
    };
    if (at === "/") return this.page(response, 200, homePage(view));
    const issue = /^\/ticket\/(\d{1,9})$/.exec(at)?.[1];
    const ticket = issue ? this.store.ticket(Number(issue)) : null;
    if (ticket) return this.page(response, 200, ticketPage(view, ticket));
    const [, of, run, name] =
      /^\/screen\/(\d{1,9})\/(\d+-\d+-[a-z_]+(?:-[a-z-]+)?)\/(\w[\w.-]*\.(?:png|jpe?g))$/.exec(
        at,
      ) ?? [];
    const picture =
      of && run?.startsWith(`${of}-`) && name
        ? readPicture(path.join(this.home, "runs", run, "screens", name))
        : null;
    if (!picture) throw new Refusal(404, "This page doesn't exist.");
    response.writeHead(200, { ...HEADERS, "content-type": picture.type });
    response.end(picture.bytes);
  }

  /**
   * Which of the two addresses a request is for: null for the one on this Mac. Refuses the rest.
   * A website can point its own name at this Mac (DNS rebinding), but it can't change the Host.
   */
  private phoneOf(headers: IncomingHttpHeaders): Phone | null {
    if (headers.host === this.host) {
      // Tailscale adds these to all it passes on, so this came from another device.
      if (
        Object.keys(headers).some((h) => /^(tailscale-|(x-)?forwarded)/.test(h))
      )
        throw new Refusal(403, "This address only works on the Mac itself.");
      return null;
    }
    const phone = savedPhone(this.store);
    if (!phone || headers.host !== phone.host)
      throw new Refusal(403, `Open the dashboard at http://${this.host}`);
    // Only ever a reason to refuse. A program on this Mac can make this header up, so it signs
    // nobody in. Requests from the internet (Funnel) and from other people don't have it.
    if (
      headers["tailscale-user-login"] !== phone.login ||
      headers["tailscale-funnel-request"] !== undefined
    )
      throw new Refusal(
        403,
        "This works only on a device signed in to the same Tailscale account as the Mac.",
      );
    return phone;
  }
  /** Checks the passcode, or the one-time code for that address. */
  private async letIn(
    request: IncomingMessage,
    phone: Phone | null,
    code: string | null,
  ): Promise<boolean> {
    const { keys, store } = this;
    if (request.method !== "POST")
      return !phone && keys.takeCode(store, code ?? "");
    const form = await readForm(request);
    if (phone && form.has("code"))
      return keys.takeCode(store, form.get("code") ?? "", "phone_code");
    return keys.isPasscode(form.get("passcode") ?? "");
  }

  /** Sends one command, the same way `luma` does. Returns the page to show next. */
  private async act(form: URLSearchParams): Promise<string> {
    const issue = form.get("issue") ?? "";
    const back =
      form.get("back") === "ticket" && /^\d{1,9}$/.test(issue)
        ? `/ticket/${issue}`
        : "/";
    const command = toCommand(form);
    if (!command) return `${back}?said=empty`;
    const key = sendCommand(this.store, command);
    for (let i = 0; i * 100 < this.waitMs && !this.store.eventResult(key); i++)
      await new Promise((resolve) => setTimeout(resolve, 100));
    return `${back}?said=${encodeURIComponent(key)}`;
  }
  /** What became of the last action. */
  private said(key: string | null): string | null {
    if (key === "empty")
      return "Nothing was sent: write or choose something first.";
    if (!key?.startsWith("command:") || !this.store.hasEvent(key)) return null;
    return (
      this.store.eventResult(key) ??
      "Saved. The runner does this as soon as the current step is finished, or when it is on again."
    );
  }

  private page(response: ServerResponse, status: number, page: Html) {
    // Lets the open page notice that something changed.
    const version = createHash("sha256").update(page.text).digest("hex");
    response.writeHead(status, {
      ...HEADERS,
      "content-type": "text/html; charset=utf-8",
      "x-version": version,
    });
    response.end(page.text.replace("<body", `<body data-version="${version}"`));
  }
  private go(
    response: ServerResponse,
    to: string,
    enter?: { session: string; phone: Phone | null },
  ) {
    response.writeHead(303, {
      ...HEADERS,
      location: to,
      ...(enter
        ? {
            "set-cookie": `${cookieName(enter.phone)}=${enter.session}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000${enter.phone ? "; Secure" : ""}`,
          }
        : {}),
    });
    response.end();
  }
}

const cookie = (name: string, header = "") =>
  header
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1) ?? "";

async function readForm(request: IncomingMessage): Promise<URLSearchParams> {
  if (
    request.headers["content-type"]?.split(";")[0] !==
    "application/x-www-form-urlencoded"
  )
    throw new Refusal(415, "That isn't a form of this page.");
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.length;
    // The rest is read and thrown away, so the browser still gets this answer.
    if (size <= MAX_FORM) parts.push(part);
    else if (size > 100 * MAX_FORM) request.destroy();
  }
  if (size > MAX_FORM) throw new Refusal(413, "That text is too long.");
  return new URLSearchParams(Buffer.concat(parts).toString("utf8"));
}

/** Turns a form into the words typed after `luma`, and lets the same code read them. */
function toCommand(form: URLSearchParams): Command | null {
  const type = form.get("type") ?? "";
  const issue = form.get("issue") ?? "";
  if (type === "pause" || type === "resume") return readCommand([type]);
  if (type === "queue") {
    const picked = form.getAll("pick");
    return picked.length ? readCommand([type, ...picked]) : null;
  }
  const words: Record<string, () => string> = {
    answer: () => answers(form),
    approve: () => form.get("version") ?? "",
    changes: () => (form.get("text") ?? "").trim(),
    merge: () => form.get("commit") ?? "",
    accept: () => form.get("code") ?? "",
    seen: () => "",
    retry: () => "",
    stop: () => "",
  };
  const text = Object.hasOwn(words, type) ? words[type]?.() : undefined;
  if (text === undefined)
    throw new Refusal(400, "This page doesn't have that button.");
  if (!text && (type === "answer" || type === "changes")) return null;
  const command = readCommand([type, issue, text]);
  // Stopping always works. Everything else counts only for what was on the page.
  if (type === "seen")
    command.payload.ids = (form.get("ids") ?? "").split(",").filter(Boolean);
  else if (type !== "stop") {
    const seq = form.get("seq") ?? "";
    if (!/^\d+$/.test(seq)) throw new Refusal(400, "This page is too old.");
    command.payload.seq = Number(seq);
  }
  return command;
}
/** One line per question, so an answer can't pass for the answer to another question. */
function answers(form: URLSearchParams): string {
  if (form.has("all")) return "OK to all";
  const lines: string[] = [];
  for (let n = 1; n < 100; n++) {
    const text = (form.get(`own-${n}`)?.trim() || form.get(`pick-${n}`)) ?? "";
    if (text.trim()) lines.push(`${n}: ${text.replace(/\s+/g, " ").trim()}`);
  }
  return lines.join("\n");
}

/** Agents make these files, so only real pictures are sent on, and links are never followed. */
export function readPicture(
  file: string,
): { type: string; bytes: Buffer } | null {
  let opened: number;
  try {
    opened = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return null;
  }
  try {
    const { size } = fstatSync(opened);
    if (!fstatSync(opened).isFile() || size > 20_000_000) return null;
    const bytes = readFileSync(opened);
    const start = bytes.subarray(0, 8).toString("hex");
    if (start === "89504e470d0a1a0a") return { type: "image/png", bytes };
    if (start.startsWith("ffd8ff")) return { type: "image/jpeg", bytes };
    return null;
  } finally {
    closeSync(opened);
  }
}
