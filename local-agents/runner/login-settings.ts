/** A settings file as read: plain data, no rules checked yet. */
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** Reads JSON with comments and trailing commas. Throws when it isn't that. */
export function readJsonc(text: string): Json {
  // Strings are matched first and kept, so `//` in an address isn't taken for a comment.
  const bare = text
    .replace(/("(?:[^"\\\n]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "$1")
    .replace(/("(?:[^"\\\n]|\\.)*")|,(?=\s*[}\]])/g, "$1");
  return JSON.parse(bare) as Json;
}

type Rule = (value: Json) => boolean;
const yesNo: Rule = (v) => typeof v === "boolean";
const from =
  (low: number, high: number): Rule =>
  (v) =>
    typeof v === "number" && Number.isInteger(v) && v >= low && v <= high;
const time: Rule = (v) => typeof v === "string" && /^\d{1,5}[smh]$/.test(v);
/** One line of plain text. `env(NAME)` would be read from the Mac's environment. */
const line: Rule = (v) =>
  typeof v === "string" &&
  v.length <= 200 &&
  !/env\s*\(/i.test(v) &&
  !/\p{Cc}/u.test(v);

/**
 * The only settings a ticket can change in its own test database. None of them holds an address,
 * a file, a key or a program, and none starts a service. Add one here only if that stays true.
 */
const ALLOWED: Record<string, Rule> = {
  "auth.jwt_expiry": from(60, 604_800),
  "auth.enable_refresh_token_rotation": yesNo,
  "auth.refresh_token_reuse_interval": from(0, 3600),
  "auth.enable_signup": yesNo,
  "auth.enable_anonymous_sign_ins": yesNo,
  "auth.enable_manual_linking": yesNo,
  "auth.minimum_password_length": from(6, 72),
  "auth.password_requirements": (v) =>
    [
      "",
      "letters_digits",
      "lower_upper_letters_digits",
      "lower_upper_letters_digits_symbols",
    ].includes(v as string),
  "auth.rate_limit.email_sent": from(1, 10_000),
  "auth.rate_limit.anonymous_users": from(1, 10_000),
  "auth.rate_limit.token_refresh": from(1, 10_000),
  "auth.rate_limit.sign_in_sign_ups": from(1, 10_000),
  "auth.rate_limit.token_verifications": from(1, 10_000),
  "auth.sessions.timebox": time,
  "auth.sessions.inactivity_timeout": time,
  "auth.email.enable_signup": yesNo,
  "auth.email.double_confirm_changes": yesNo,
  "auth.email.enable_confirmations": yesNo,
  "auth.email.secure_password_change": yesNo,
  "auth.email.max_frequency": time,
  "auth.email.otp_length": from(6, 10),
  "auth.email.otp_expiry": from(60, 86_400),
};
/** The emails a ticket can write. Each has one fixed file, so a ticket can't name another. */
const EMAILS = [
  "invite",
  "confirmation",
  "recovery",
  "magic_link",
  "email_change",
  "reauthentication",
];
for (const email of EMAILS) {
  ALLOWED[`auth.email.template.${email}.subject`] = line;
  ALLOWED[`auth.email.template.${email}.content_path`] = (v) =>
    v === `./${emailFile(email)}`;
}
export function emailFile(email: string): string {
  return `supabase/templates/${email}.html`;
}

const isGroup = (value: Json | undefined): value is { [key: string]: Json } =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Every single setting with its full name, such as `auth.email.otp_length`. */
function flat(value: Json, name = ""): Map<string, Json> {
  if (!isGroup(value) || Object.keys(value).length === 0)
    return new Map([[name, value]]);
  return new Map(
    Object.entries(value).flatMap(([key, inner]) => [
      ...flat(inner, name ? `${name}.${key}` : key),
    ]),
  );
}

export type LoginSettings = {
  /** The approved settings with the ticket's allowed ones in place, as JSON. */
  config: string;
  /** Files with the text of emails the ticket wrote. */
  emails: string[];
  /** Names of settings the ticket changed that aren't used. */
  ignored: string[];
};

/** Puts a ticket's login settings into the approved ones. The ticket's file is never used itself. */
export function withLoginSettings(
  approved: string,
  ticket: string | null,
): LoginSettings {
  const result = readJsonc(approved);
  if (!isGroup(result)) throw new Error("The approved settings aren't a list");
  const mine = flat(result);
  let theirs = new Map<string, Json>();
  const ignored: string[] = [];
  try {
    if (ticket !== null) theirs = flat(readJsonc(ticket));
  } catch {
    ignored.push("the whole file, because it can't be read");
  }
  const emails: string[] = [];
  for (const [name, value] of theirs) {
    // `project_id` and the ports are the runner's own, so those always differ.
    if (JSON.stringify(mine.get(name)) === JSON.stringify(value)) continue;
    const rule = Object.hasOwn(ALLOWED, name) ? ALLOWED[name] : undefined;
    if (!rule?.(value)) {
      ignored.push(/^[\w.]{1,80}$/.test(name) ? name : "one with an odd name");
      continue;
    }
    // Every name in ALLOWED is written above, so a ticket can't pick where this writes.
    const keys = name.split(".");
    const last = keys.pop()!;
    let group = result;
    for (const key of keys) {
      const next = Object.hasOwn(group, key) ? group[key] : undefined;
      if (isGroup(next)) group = next;
      else group = group[key] = {};
    }
    group[last] = value;
  }
  for (const email of EMAILS)
    if (theirs.has(`auth.email.template.${email}.content_path`)) {
      const used = flat(result).get(
        `auth.email.template.${email}.content_path`,
      );
      if (used === `./${emailFile(email)}`) emails.push(emailFile(email));
    }
  return { config: JSON.stringify(result, null, 2), emails, ignored };
}
