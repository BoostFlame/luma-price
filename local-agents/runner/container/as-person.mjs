#!/usr/bin/env node
// Lets QA ask the test database something as one of the sample accounts, the way the app would:
// signed in, with the public key, so the database's own access rules decide. It knows only the
// runner's own test database, at a fixed address inside the container. It can't use a service key
// or reach any other project.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const DATABASE = "http://127.0.0.1:54321";
/** The sample accounts and their public password, from supabase/seed.sql. They exist only locally. */
export const PEOPLE = {
  admin: "admin@tienda.bo",
  helper: "ayudante@tienda.bo",
  deactivated: "inactiva@tienda.bo",
  "signed-out": null,
};
export const PASSWORD = "tienda123";

export const USAGE = `Usage: as-person <who> <action> <table or function> [filter] [column=value ...]
  who:    ${Object.keys(PEOPLE).join(", ")}
  as-person helper read products "select=name,unit_price_cents&limit=5"
  as-person admin add products "name=Arroz 1 kg" category_id=<id> unit_price_cents=950
  as-person helper change products "id=eq.<id>" unit_price_cents=1
  as-person deactivated delete products "id=eq.<id>"
  as-person admin call normalize_text "raw=Azúcar"
Filters are written as in the Supabase REST API. A value that is valid JSON is sent as that type
(950, null, true); anything else is sent as text.`;

const METHODS = {
  read: "GET",
  add: "POST",
  change: "PATCH",
  delete: "DELETE",
  call: "POST",
};
const MOST_ROWS = 50;

function values(pairs) {
  return Object.fromEntries(
    pairs.map((pair) => {
      const at = pair.indexOf("=");
      if (at < 1) throw new Error(`"${pair}" isn't column=value.\n${USAGE}`);
      const text = pair.slice(at + 1);
      try {
        return [pair.slice(0, at), JSON.parse(text)];
      } catch {
        return [pair.slice(0, at), text];
      }
    }),
  );
}

/**
 * What to send, or an error that says how to write it.
 * @param {string[]} args
 */
export function readCommand([who, action, target, ...rest]) {
  if (
    !Object.hasOwn(PEOPLE, who ?? "") ||
    !Object.hasOwn(METHODS, action ?? "")
  )
    throw new Error(USAGE);
  // A plain name only, so the address always stays inside the database's tables and functions.
  if (!/^[a-z_][a-z0-9_]*$/.test(target ?? ""))
    throw new Error(`"${target ?? ""}" isn't a table or function.\n${USAGE}`);
  const filtered =
    action === "read" || action === "change" || action === "delete";
  const filter = filtered ? (rest.shift() ?? "") : "";
  if (filtered && action !== "read" && !filter.includes("="))
    throw new Error(`"${action}" needs a filter, such as "id=eq.<id>".`);
  if ((action === "read" || action === "delete") && rest.length)
    throw new Error(`Put the whole filter in one pair of quotes.\n${USAGE}`);
  if ((action === "add" || action === "change") && !rest.length)
    throw new Error(`"${action}" needs at least one column=value.`);
  const path = `/rest/v1/${action === "call" ? "rpc/" : ""}${target}`;
  return {
    who,
    action,
    method: METHODS[action],
    path: filter ? `${path}?${new URLSearchParams(filter)}` : path,
    body:
      METHODS[action] === "GET" || action === "delete"
        ? undefined
        : values(rest),
  };
}

/**
 * Signs in, sends one request and describes the answer. A refusal is an answer, not an error.
 * @param {string[]} args
 * @param {string} key
 */
export async function asPerson(args, key, send = fetch) {
  const { who, action, method, path, body } = readCommand(args);
  const headers = { apikey: key, "content-type": "application/json" };
  const email = PEOPLE[who];
  if (email) {
    const login = await send(`${DATABASE}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers,
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    const { access_token: token } = await login.json();
    if (!token)
      throw new Error(
        `The ${who} sample account couldn't sign in (HTTP ${login.status}). Nothing was tested.`,
      );
    headers.authorization = `Bearer ${token}`;
  }
  const ask = (prefer) =>
    send(DATABASE + path, {
      method,
      headers: { ...headers, prefer },
      body: body && JSON.stringify(body),
    });
  const writes = action === "add" || action === "change" || action === "delete";
  let answer = await ask("return=representation");
  let text = await answer.text();
  // Giving the row back needs permission to read it. Without this, a write that is allowed to
  // someone who can't read would look refused.
  if (writes && !answer.ok && text.includes('"42501"')) {
    const blind = await ask("return=minimal");
    if (blind.ok)
      return `${who}, ${action}: ACCEPTED (HTTP ${blind.status}), but this person can't read the row back. Read it as admin to see what changed.`;
    answer = blind;
    text = await blind.text();
  }
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    if (text) data = text;
  }
  const shown = JSON.stringify(
    Array.isArray(data) ? data.slice(0, MOST_ROWS) : data,
    null,
    1,
  );
  if (!answer.ok)
    return `${who}, ${action}: REFUSED (HTTP ${answer.status})\n${shown}`;
  const rows = Array.isArray(data)
    ? `, ${data.length} row(s)${data.length > MOST_ROWS ? `, the first ${MOST_ROWS} shown` : ""}`
    : "";
  const none =
    (action === "change" || action === "delete") && !data?.length
      ? " Nothing changed: no row matched that this person may touch."
      : "";
  return `${who}, ${action}: HTTP ${answer.status}${rows}.${none}\n${shown}`;
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
)
  try {
    const key = process.env.LUMA_TEST_PUBLIC_KEY;
    if (!key) throw new Error("No test database runs for this agent.");
    console.log(await asPerson(process.argv.slice(2), key));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
