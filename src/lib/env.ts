import { z } from "zod";

/**
 * Environment variables the app reads. Parsed lazily (on first use), so the
 * build and unit tests work without a database. Error messages name the
 * variable but never print its value.
 */

const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
});

const serverEnvSchema = publicEnvSchema.extend({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;
export type ServerEnv = z.infer<typeof serverEnvSchema>;

type EnvSource = Record<string, string | undefined>;

function parseEnv<T extends z.ZodType>(
  schema: T,
  source: EnvSource,
): z.infer<T> {
  const result = schema.safeParse(source);
  if (!result.success) {
    const names = [
      ...new Set(result.error.issues.map((issue) => String(issue.path[0]))),
    ];
    throw new Error(
      `Missing or invalid environment variables: ${names.join(", ")}. See .env.example.`,
    );
  }
  return result.data;
}

/**
 * Public values, safe in the browser. Next.js inlines NEXT_PUBLIC_ variables
 * only when they are read by their full name, so the default source lists them.
 */
export function getPublicEnv(
  source: EnvSource = {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  },
): PublicEnv {
  return parseEnv(publicEnvSchema, source);
}

/** Public values plus the service-role key. Server code only. */
export function getServerEnv(source: EnvSource = process.env): ServerEnv {
  return parseEnv(serverEnvSchema, source);
}
