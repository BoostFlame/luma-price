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
const PHONE_CODE_MS = 5 * 60_000;

const same = (a: string, b: string) => {
  const [x, y] = [a, b].map((t) => createHash("sha256").update(t).digest());
  return !!x && !!y && timingSafeEqual(x, y);
};

/** Where a one-time code signs in. */
type Place = "open_code" | "phone_code";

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

  /**
   * What the cookie holds: when it ends, and a signature only this Mac can make. A phone's is
   * signed together with the id of the phone access that is on, so it works nowhere else.
   */
  session(now = Date.now(), phone?: string): string {
    const ends = String(now + SESSION_MS);
    return `${ends}.${this.sign("session", ends, ...(phone ? [phone] : []))}`;
  }
  isSession(value: string, phone?: string, now = Date.now()): boolean {
    const [ends = "", signature = ""] = value.split(".");
    return (
      /^\d+$/.test(ends) &&
      same(signature, this.sign("session", ends, ...(phone ? [phone] : []))) &&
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
    return this.makeCode(store, "open_code", now + CODE_MS);
  }
  /** The same for a phone. It is shorter, so its QR code is easier to read, and lasts longer. */
  phoneCode(store: Store, now = Date.now()): string {
    return this.makeCode(store, "phone_code", now + PHONE_CODE_MS, 16);
  }
  takeCode(store: Store, code: string, place: Place = "open_code"): boolean {
    return store.transaction(() => {
      const [ends, signature = ""] = (store.meta(place) ?? "").split(" ");
      if (!same(signature, this.sign(place, code))) return false;
      store.setMeta(place, null);
      return Number(ends) > Date.now();
    });
  }
  /** A new code replaces the last one for that place. */
  private makeCode(store: Store, place: Place, ends: number, bytes = 32) {
    const code = randomBytes(bytes).toString("base64url");
    store.setMeta(place, `${ends} ${this.sign(place, code)}`);
    return code;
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
