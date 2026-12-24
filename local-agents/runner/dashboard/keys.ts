import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import {
  closeSync,
  fstatSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import type { Store } from "../store.ts";

const SESSION_MS = 30 * 86_400_000;
const CODE_MS = 60_000;

const same = (a: string, b: string) => {
  const [x, y] = [a, b].map((t) => createHash("sha256").update(t).digest());
  return !!x && !!y && timingSafeEqual(x, y);
};

/** The dashboard's passcode, and everything made from it. Agents never see any of it. */
export class Keys {
  private readonly passcode: string;

  constructor(home: string) {
    const file = path.join(home, "dashboard.key");
    this.passcode = read(file) ?? make(file);
  }

  private sign(...parts: string[]): string {
    return createHmac("sha256", this.passcode)
      .update(JSON.stringify(parts))
      .digest("base64url");
  }
  isPasscode(text: string): boolean {
    return same(text.trim(), this.passcode);
  }

  /** What the cookie holds: when it ends, and a signature only this Mac can make. */
  session(now = Date.now()): string {
    const ends = String(now + SESSION_MS);
    return `${ends}.${this.sign("session", ends)}`;
  }
  isSession(value: string, now = Date.now()): boolean {
    const [ends = "", signature = ""] = value.split(".");
    return (
      /^\d+$/.test(ends) &&
      same(signature, this.sign("session", ends)) &&
      Number(ends) > now
    );
  }
  /** Goes with every action, so another website can't press a button here. */
  actionToken(session: string): string {
    return this.sign("action", session);
  }
  isActionToken(token: string, session: string): boolean {
    return same(token, this.actionToken(session));
  }

  /** Lets `luma open` sign the browser in without showing the passcode. Works once. */
  oneTimeCode(store: Store, now = Date.now()): string {
    const code = randomBytes(32).toString("base64url");
    store.setMeta("open_code", `${now + CODE_MS} ${this.sign("code", code)}`);
    return code;
  }
  takeCode(store: Store, code: string, now = Date.now()): boolean {
    return store.transaction(() => {
      const [ends, signature = ""] = (store.meta("open_code") ?? "").split(" ");
      if (!same(signature, this.sign("code", code))) return false;
      store.setMeta("open_code", null);
      return Number(ends) > now;
    });
  }
}

/** Null when there is no passcode yet, or when others on this Mac could have read it. */
function read(file: string): string | null {
  let opened: number;
  try {
    opened = openSync(file, "r");
  } catch {
    return null;
  }
  try {
    const { mode, uid } = fstatSync(opened);
    const text = readFileSync(opened, "utf8").trim();
    const mine = uid === process.getuid?.() && (mode & 0o077) === 0;
    return mine && text.length >= 43 ? text : null;
  } finally {
    closeSync(opened);
  }
}
function make(file: string): string {
  const passcode = randomBytes(32).toString("base64url");
  rmSync(file, { force: true });
  try {
    writeFileSync(file, `${passcode}\n`, { mode: 0o600, flag: "wx" });
  } catch (error) {
    // `luma open` and the dashboard can both be the first to need it.
    const made = read(file);
    if (made) return made;
    throw error;
  }
  return passcode;
}
