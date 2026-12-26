import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Read the Supabase variables (and SUPABASE_DB_TESTS) from .env.local, like
// Next.js does, so database tests can run locally. Shell variables win.
function supabaseEnvFromFile(): Record<string, string> {
  const file = fileURLToPath(new URL("./.env.local", import.meta.url));
  if (!existsSync(file)) return {};
  return Object.fromEntries(
    Object.entries(parseEnv(readFileSync(file, "utf8"))).filter(
      ([name, value]) =>
        name.includes("SUPABASE_") &&
        value !== undefined &&
        process.env[name] === undefined,
    ),
  ) as Record<string, string>;
}

export default defineConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
    // "server-only" throws outside Next's server build. Tests run server code
    // directly, so they get its empty twin. The real guard still runs in
    // `pnpm build`, and boundaries.test.ts checks the import is there.
    alias: {
      "server-only": fileURLToPath(
        new URL("./node_modules/server-only/empty.js", import.meta.url),
      ),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    include: [
      "src/**/*.test.{ts,tsx}",
      "messages/**/*.test.ts",
      "scripts/**/*.test.ts",
      "local-agents/**/*.test.ts",
    ],
    env: supabaseEnvFromFile(),
    // next-intl imports "next/server" without ".js", which only a bundler (or
    // Vite, when the package is inlined) resolves. src/proxy.db.test.ts needs it.
    server: { deps: { inline: ["next-intl"] } },
  },
});
