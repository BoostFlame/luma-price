import type { Enums, Tables } from "@/lib/database.types";

export type Role = Enums<"user_role">;

export type RoleProfile = Pick<Tables<"profiles">, "role" | "active">;

/**
 * True only for an active Admin: the same rule as `is_admin()` in the database.
 * Use it to decide what to show or to stop early on the server. The database's
 * Row Level Security remains the real guard.
 */
export function isAdmin(profile: RoleProfile | null | undefined): boolean {
  return profile?.role === "admin" && profile.active;
}
