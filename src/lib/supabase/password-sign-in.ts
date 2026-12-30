import "server-only";

import { z } from "zod";

import { getPublicEnv } from "@/lib/env";

const settingsSchema = z.object({
  external: z.object({ email: z.boolean() }),
});

/**
 * Whether email and password sign-in is on (#114). The switch is Supabase's
 * own Email provider setting, asked on every use so a change needs no deploy.
 * "unknown" must be treated as not on.
 */
export async function passwordSignIn(): Promise<"on" | "off" | "unknown"> {
  const env = getPublicEnv();
  try {
    const response = await fetch(
      `${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`,
      {
        headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY },
        cache: "no-store",
        signal: AbortSignal.timeout(3000),
      },
    );
    if (response.ok) {
      const settings = settingsSchema.safeParse(await response.json());
      if (settings.success) return settings.data.external.email ? "on" : "off";
    }
    console.error("auth: unexpected login settings answer", response.status);
  } catch {
    console.error("auth: login settings request failed");
  }
  return "unknown";
}
