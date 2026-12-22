// Creates the first Admin account (spec 001, AC-4.4). The project owner runs it
// on their own computer: `pnpm db:first-admin <email> [--env <file>]`.
// It uses the service-role key, which skips every access rule, and never prints
// it. See docs/operations/first-admin.md.
import { randomBytes } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs as parseCliArgs, parseEnv } from "node:util";

import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

/** @typedef {import("@supabase/supabase-js").SupabaseClient<import("../src/lib/database.types").Database>} AdminClient */

const USAGE = "Usage: pnpm db:first-admin <email> [--env <file>]";

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

const envSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
});

/**
 * Reads the command line: one email and an optional env file. The option is
 * `--env` because Node has its own `--env-file` flag.
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const { values, positionals } = parseCliArgs({
    args: argv,
    options: { env: { type: "string", default: ".env.local" } },
    allowPositionals: true,
  });
  if (positionals.length !== 1) {
    throw new Error(`Give exactly one email. ${USAGE}`);
  }
  const email = emailSchema.safeParse(positionals[0]);
  if (!email.success) {
    throw new Error(`That is not a valid email address. ${USAGE}`);
  }
  return { email: email.data, envFile: values.env };
}

/**
 * Makes `email` an active Admin. An existing account is promoted and keeps its
 * password; otherwise the account is created with a new strong password.
 * Throws, changing nothing, when the account found by `email` now signs in with
 * another address.
 * @param {AdminClient} client a client with the service-role key
 * @param {string} email lowercase, as Supabase Auth stores it
 * @returns {Promise<{ status: "promoted" } | { status: "created", password: string }>}
 */
export async function createFirstAdmin(client, email) {
  const promote = async (id) => {
    const { error } = await client
      .from("profiles")
      .update({ role: "admin", active: true })
      .eq("id", id)
      .select()
      .single();
    if (error) {
      throw new Error(`Could not make the account an Admin: ${error.message}`);
    }
  };

  const existing = await client
    .from("profiles")
    .select("id")
    .eq("email", email)
    .maybeSingle();
  if (existing.error) {
    throw new Error(`Could not read the profiles: ${existing.error.message}`);
  }
  if (existing.data) {
    // The profile keeps the email from when the account was created, so check
    // that the account still signs in with it.
    const account = await client.auth.admin.getUserById(existing.data.id);
    if (account.error) {
      throw new Error(`Could not read the account: ${account.error.message}`);
    }
    const loginEmail = account.data.user.email?.toLowerCase();
    if (loginEmail !== email) {
      throw new Error(
        `Nothing was changed: the account created as ${email} (User UID ${existing.data.id}) now signs in with another email. See docs/operations/first-admin.md.`,
      );
    }
    await promote(existing.data.id);
    return { status: "promoted" };
  }

  const password = randomBytes(18).toString("base64url");
  const { data, error } = await client.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) {
    throw new Error(`Could not create the account: ${error.message}`);
  }
  try {
    await promote(data.user.id);
  } catch (promotionError) {
    // Don't leave a half-made account behind: its password was never shown.
    const removal = await client.auth.admin.deleteUser(data.user.id);
    if (removal.error) {
      throw new Error(
        `${promotionError.message}. The new account could not be removed: delete ${email} in Supabase, then run the command again.`,
      );
    }
    throw promotionError;
  }
  return { status: "created", password };
}

/** @param {string} envFile */
function readEnv(envFile) {
  let text;
  try {
    text = readFileSync(envFile, "utf8");
  } catch {
    throw new Error(`Could not read the settings file ${envFile}.`);
  }
  const result = envSchema.safeParse(parseEnv(text));
  if (!result.success) {
    const names = [
      ...new Set(result.error.issues.map((issue) => String(issue.path[0]))),
    ];
    throw new Error(
      `Missing or invalid in ${envFile}: ${names.join(", ")}. See .env.example.`,
    );
  }
  return result.data;
}

async function main() {
  const { email, envFile } = parseArgs(process.argv.slice(2));
  const env = readEnv(envFile);
  // Shown before anything changes, so a wrong database is noticed.
  console.log(`Database: ${env.NEXT_PUBLIC_SUPABASE_URL}`);
  console.log(`Account:  ${email}`);

  const client = createClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const result = await createFirstAdmin(client, email);

  if (result.status === "promoted") {
    console.log(
      "This account already existed. It is now an active Admin; its password is unchanged.",
    );
    return;
  }
  console.log("Created the account as an active Admin.");
  console.log(`Password: ${result.password}`);
  console.log("Save it in a password manager now: it is not shown again.");
}

// Run only when started directly, not when a test imports the file.
const startedDirectly =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;

if (startedDirectly) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
