// AC-2.3 build check: fails if the service-role key's value is in any file
// sent to the browser. Run after `pnpm build`: `pnpm check:bundle`.
// It never prints the key, only the files that contain it.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const KEY_NAME = "SUPABASE_SERVICE_ROLE_KEY";
const root = process.cwd();
const staticDir = path.join(root, ".next", "static");

// Next.js reads .env.local and .env at build time, so read them here too.
for (const file of [".env.local", ".env"]) {
  if (!process.env[KEY_NAME] && existsSync(path.join(root, file))) {
    process.loadEnvFile(path.join(root, file));
  }
}

const key = process.env[KEY_NAME];
if (!key) {
  console.error(
    `check:bundle: ${KEY_NAME} is not set, so there is nothing to look for. Set it (CI uses a dummy value) and build again.`,
  );
  process.exit(1);
}
if (key.length < 16) {
  console.error(
    `check:bundle: ${KEY_NAME} is shorter than 16 characters, too short to search for safely.`,
  );
  process.exit(1);
}
if (!existsSync(staticDir)) {
  console.error(
    "check:bundle: .next/static not found. Run `pnpm build` first.",
  );
  process.exit(1);
}

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
}

const all = files(staticDir);
const leaks = all.filter((file) => readFileSync(file).includes(key));

if (leaks.length > 0) {
  console.error(`check:bundle: ${KEY_NAME} was found in browser files:`);
  for (const file of leaks) console.error(`  ${path.relative(root, file)}`);
  process.exit(1);
}

console.log(
  `check:bundle: ${KEY_NAME} is in none of ${all.length} browser files.`,
);
