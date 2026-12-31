import "server-only";

import { createClient } from "@/lib/supabase/server";

import type { Person } from "./person";

/** Everyone on the list, active first. RLS lets only an Admin read them all. */
export async function readPeople(): Promise<Person[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, email, role, active")
    .order("active", { ascending: false })
    .order("created_at");
  if (error) {
    console.error("users: list failed", error.code);
    throw new Error("users: list failed");
  }
  return data.map(({ full_name, ...person }) => ({
    ...person,
    fullName: full_name,
  }));
}
