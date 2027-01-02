// Brings SpeedSix-Dev, the online test database behind PR previews, up to date:
// applies the new files in supabase/migrations/ and loads the sample products.
// Started only by .github/workflows/dev-database.yml, after every merge.
// Doc: docs/operations/dev-database.md
//
// It holds the dev database's password and its log is public: keep it free of
// npm packages, and never print a connection string.
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { sampleData } from "./sample-data.mjs";

// SpeedSix-Prod's project reference. Not a secret: it is part of the address the
// app's sign-in page sends people to. It is written here so that no mix-up of
// GitHub secrets can point this script at the store's real data.
const PRODUCTION_REF = "lipxxgldxfwnnvfvpfbp";

// Migrations pasted into SpeedSix-Dev by hand before this script existed. Supabase
// has no record of those, so a plain push would fail on "already exists". Each one
// lists things it creates: all there means it was applied, none means it wasn't.
// Newer migrations never belong in this list.
const PASTED_BY_HAND = {
  20261222120000: [
    "to_regclass('public.profiles')",
    "to_regprocedure('public.is_admin()')",
    "to_regprocedure('public.handle_new_user()')",
    "to_regprocedure('public.set_updated_at()')",
  ],
  20261231050000: ["to_regprocedure('public.keep_alive()')"],
  20261231060000: [
    "(select attname from pg_attribute where attrelid = to_regclass('public.profiles') and attname = 'full_name' and not attisdropped)",
    "to_regprocedure('public.copy_google_name()')",
    "to_regprocedure('public.keep_last_admin()')",
    "to_regprocedure('public.set_person_role(uuid, text)')",
    "to_regprocedure('public.set_person_active(uuid, boolean)')",
  ],
  20270101120000: [
    "to_regprocedure('public.normalize_text(text)')",
    "to_regprocedure('public.is_active_user()')",
    "to_regclass('public.categories')",
    "to_regclass('public.products')",
    "(select polname from pg_policy where polrelid = to_regclass('public.products') and polname = 'Admins delete products')",
  ],
  20270101130000: [
    "to_regclass('public.store_settings')",
    "(select polname from pg_policy where polrelid = to_regclass('public.store_settings') and polname = 'Admins change store settings')",
  ],
};

/** Prints one line per migration above: version|things found|things expected. */
export const PASTED_SQL = Object.entries(PASTED_BY_HAND)
  .map(
    ([version, things]) =>
      `select '${version}', num_nonnulls(${things.join(", ")}), ${things.length}`,
  )
  .join("\nunion all\n")
  .concat("\norder by 1;\n");

const HISTORY_EXISTS_SQL =
  "select to_regclass('supabase_migrations.schema_migrations') is not null;\n";
const HISTORY_SQL =
  "select version from supabase_migrations.schema_migrations order by version;\n";

/** @param {string | undefined} address https://<project>.supabase.co */
function projectRef(address) {
  return /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(
    (address ?? "").trim(),
  )?.[1];
}

/**
 * The connection string, only when it is certainly SpeedSix-Dev's. Throws
 * otherwise, without repeating any part of it.
 * @param {Record<string, string | undefined>} env
 */
export function devDatabase(env) {
  const text = (env.SUPABASE_DEV_DB_URL ?? "").trim();
  if (text === "") {
    throw new Error("The secret SUPABASE_DEV_DB_URL is missing.");
  }
  const devRef = projectRef(env.KEEPALIVE_DEV_URL);
  const prodRef = projectRef(env.KEEPALIVE_PROD_URL);
  if (!devRef || !prodRef) {
    throw new Error(
      "KEEPALIVE_DEV_URL or KEEPALIVE_PROD_URL is missing or isn't a Supabase address.",
    );
  }
  if (prodRef !== PRODUCTION_REF || devRef === PRODUCTION_REF) {
    throw new Error(
      "KEEPALIVE_DEV_URL and KEEPALIVE_PROD_URL are mixed up, or production moved.",
    );
  }

  // Strict on purpose. A "?" could send the connection to another server, and an
  // unescaped character in the password could hide where the address starts.
  const match =
    /^postgres(?:ql)?:\/\/postgres\.([a-z0-9]{20}):([A-Za-z0-9._~!$&'()*+,;=%-]+)@[a-z0-9-]+\.pooler\.supabase\.com:5432\/postgres$/.exec(
      text,
    );
  if (!match) {
    throw new Error(
      "SUPABASE_DEV_DB_URL isn't a Session pooler connection string with the password filled in.",
    );
  }
  const [, ref, password] = match;
  if (ref === PRODUCTION_REF) {
    throw new Error(
      "SUPABASE_DEV_DB_URL is the PRODUCTION database. Replace it with SpeedSix-Dev's.",
    );
  }
  if (ref !== devRef) {
    throw new Error("SUPABASE_DEV_DB_URL isn't SpeedSix-Dev's.");
  }
  return { url: text, password };
}

/**
 * Which hand-pasted migrations to record as applied. Throws when one is only
 * partly there: guessing could skip or repeat half of it.
 * @param {string[]} recorded versions Supabase already knows about
 * @param {string[]} rows the output of PASTED_SQL
 */
export function toRecord(recorded, rows) {
  const versions = [];
  for (const row of rows) {
    const [version, found, expected] = row.split("|");
    if (recorded.includes(version) || found === "0") continue;
    if (found !== expected) {
      throw new Error(
        `Migration ${version} is only partly in SpeedSix-Dev (${found} of ${expected} things found). Nothing was changed.`,
      );
    }
    versions.push(version);
  }
  return versions;
}

/**
 * @param {string} command
 * @param {string[]} args
 * @param {string} [input]
 */
function run(command, args, input) {
  const result = spawnSync(command, args, {
    input,
    encoding: "utf8",
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", "inherit"],
  });
  if (result.error) throw new Error(`${command} could not be started.`);
  if (result.status !== 0) throw new Error(`${command} failed (see above).`);
  return result.stdout;
}

/**
 * Applies the migrations, then the samples. The caller must have checked the
 * address with devDatabase().
 * @param {string} url
 */
export function updateDatabase(url) {
  /** @param {string} sql */
  const query = (sql) =>
    run(
      "psql",
      ["-d", url, "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-1"],
      sql,
    )
      .split("\n")
      .filter(Boolean);

  const recorded =
    query(HISTORY_EXISTS_SQL)[0] === "t" ? query(HISTORY_SQL) : [];
  const pasted = toRecord(recorded, query(PASTED_SQL));
  if (pasted.length > 0) {
    console.log(`Already there, now recorded: ${pasted.join(", ")}`);
    run("supabase", [
      ...["migration", "repair", "--status", "applied", ...pasted],
      ...[`--remote=${url}`, "--yes"],
    ]);
  }

  // Without --include-seed: seed.sql holds accounts with a public password.
  process.stdout.write(
    run("supabase", ["db", "push", `--remote=${url}`, "--yes"]),
  );

  const seed = new URL("../supabase/seed.sql", import.meta.url);
  query(sampleData(readFileSync(seed, "utf8")));
  console.log("SpeedSix-Dev is up to date and has the sample products.");
}

// Run only when started directly, not when a test imports the file.
const startedDirectly =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;

if (startedDirectly) {
  try {
    const { url, password } = devDatabase(process.env);
    // GitHub hides the whole secret in logs; this hides the password on its own.
    console.log(`::add-mask::${password}`);
    updateDatabase(url);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.log(`::error::${message} See docs/operations/dev-database.md.`);
    process.exitCode = 1;
  }
}
