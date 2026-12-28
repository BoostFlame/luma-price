import "server-only";

import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Whether the account that just proved who it is may come in. When it may not,
 * or we can't tell, this device's session is closed again.
 */
export async function checkActive(
  supabase: Supabase,
  userId: string,
): Promise<"active" | "deactivated" | "error"> {
  const { data, error } = await supabase
    .from("profiles")
    .select("active")
    .eq("id", userId)
    .maybeSingle();
  if (!error && data?.active) return "active";

  await supabase.auth.signOut({ scope: "local" });
  if (error) {
    console.error("auth: profile read failed", error.code);
    return "error";
  }
  return "deactivated";
}
