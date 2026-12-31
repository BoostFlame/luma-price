import "server-only";

import { createServerClient, type SetAllCookies } from "@supabase/ssr";
import { cookies } from "next/headers";

import type { Database } from "@/lib/database.types";
import { getPublicEnv } from "@/lib/env";

import { authCookieOptions } from "./cookies";

/** Takes a cookie write over: call `write` to send it, or don't to drop it. */
export type HoldCookies = (
  cookies: Parameters<SetAllCookies>[0],
  write: () => void,
) => void;

/**
 * Supabase client for server components, server actions and route handlers.
 * Uses the anon key and the signed-in person's cookies, so Row Level Security
 * applies. Create one per request.
 */
export async function createClient(hold?: HoldCookies) {
  const env = getPublicEnv();
  const cookieStore = await cookies();

  return createServerClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookieOptions: authCookieOptions,
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          const write = () => {
            try {
              for (const { name, value, options } of cookiesToSet) {
                cookieStore.set(name, value, options);
              }
            } catch {
              // Server components can't set cookies. src/proxy.ts renews the
              // session on every page request, so this is safe to skip.
            }
          };
          if (hold) hold(cookiesToSet, write);
          else write();
        },
      },
    },
  );
}
