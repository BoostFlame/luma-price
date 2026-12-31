"use server";

import { hasLocale } from "next-intl";
import { refresh } from "next/cache";

import { redirect } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";
import type { Account } from "@/lib/auth/account";
import { AccountUnavailableError } from "@/lib/auth/account-unavailable";
import { ADMINS_ONLY, SIGN_IN, USERS } from "@/lib/auth/paths";
import { requireAdmin } from "@/lib/auth/require-admin";
import type { Role } from "@/lib/roles";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

import {
  addPersonSchema,
  personActiveSchema,
  personRoleSchema,
} from "./schemas";

// Every action checks for an active Admin before it reads or writes anything.
// Only error codes are logged: never an email or a raw message.

export type AddPersonResult =
  | { status: "added"; email: string; role: Role }
  | { status: "duplicate"; personId: string | null; active: boolean }
  | { status: "invalid" | "error" };

export type SaveResult = {
  status: "saved" | "last-admin" | "invalid" | "error";
};

function toLocale(value: unknown): Locale {
  return hasLocale(routing.locales, value) ? value : routing.defaultLocale;
}

/**
 * `requireAdmin` for an action. The refresh before its redirect reloads the
 * menu too, so someone who lost the Admin role doesn't keep the Admin links.
 * Null when the account can't be checked: no refresh, so the form stays.
 */
async function requireAdminInAction(locale: Locale): Promise<Account | null> {
  try {
    return await requireAdmin(locale, { savingOn: USERS });
  } catch (redirected) {
    if (redirected instanceof AccountUnavailableError) return null;
    refresh();
    throw redirected;
  }
}

async function createPerson(
  email: string,
  role: Role,
): Promise<AddPersonResult> {
  const supabase = await createClient();
  const { data: known, error: readError } = await supabase
    .from("profiles")
    .select("id, active")
    .eq("email", email)
    .limit(1)
    .maybeSingle();
  if (readError) {
    console.error("users: lookup failed", readError.code);
    return { status: "error" };
  }
  if (known) {
    return { status: "duplicate", personId: known.id, active: known.active };
  }

  // The service-role key is only for creating the account, or deleting a
  // half-made one. A confirmed account with no password: no email is sent.
  const service = createAdminClient();
  const { data, error } = await service.auth.admin.createUser({
    email,
    email_confirm: true,
  });
  if (error) {
    if (error.code === "email_exists") {
      return { status: "duplicate", personId: null, active: true };
    }
    console.error("users: create failed", error.code);
    return { status: "error" };
  }

  if (role === "admin") {
    // With the Admin's own session, so the database checks them again.
    const { error: roleError } = await supabase.rpc("set_person_role", {
      person_id: data.user.id,
      new_role: role,
    });
    if (roleError) {
      console.error("users: set role failed", roleError.code);
      const { error: deleteError } = await service.auth.admin.deleteUser(
        data.user.id,
      );
      if (deleteError) console.error("users: undo failed", deleteError.code);
      return { status: "error" };
    }
  }
  return { status: "added", email, role };
}

export async function addPerson(
  input: unknown,
  locale: unknown,
): Promise<AddPersonResult> {
  if (!(await requireAdminInAction(toLocale(locale)))) {
    return { status: "error" };
  }
  const parsed = addPersonSchema.safeParse(input);
  if (!parsed.success) return { status: "invalid" };

  const result = await createPerson(parsed.data.email, parsed.data.role);
  refresh();
  return result;
}

/** What a database function's error means for the person on the page. */
function failed(code: string, locale: Locale): SaveResult {
  // The caller stopped being an Admin after the check above.
  if (code === "42501") {
    refresh();
    return redirect({ href: ADMINS_ONLY, locale });
  }
  refresh();
  if (code === "LP001") return { status: "last-admin" };
  console.error("users: change failed", code);
  return { status: "error" };
}

export async function setPersonRole(
  input: unknown,
  locale: unknown,
): Promise<SaveResult> {
  const lang = toLocale(locale);
  const account = await requireAdminInAction(lang);
  if (!account) return { status: "error" };
  const parsed = personRoleSchema.safeParse(input);
  if (!parsed.success) return { status: "invalid" };
  const { personId, role } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_person_role", {
    person_id: personId,
    new_role: role,
  });
  if (error) return failed(error.code, lang);

  refresh();
  if (personId === account.id && role === "helper") {
    return redirect({ href: ADMINS_ONLY, locale: lang });
  }
  return { status: "saved" };
}

export async function setPersonActive(
  input: unknown,
  locale: unknown,
): Promise<SaveResult> {
  const lang = toLocale(locale);
  const account = await requireAdminInAction(lang);
  if (!account) return { status: "error" };
  const parsed = personActiveSchema.safeParse(input);
  if (!parsed.success) return { status: "invalid" };
  const { personId, active } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_person_active", {
    person_id: personId,
    new_active: active,
  });
  if (error) return failed(error.code, lang);

  refresh();
  if (personId === account.id && !active) {
    const { error: signOutError } = await supabase.auth.signOut({
      scope: "local",
    });
    if (signOutError) {
      console.error("users: sign out failed", signOutError.code);
    }
    return redirect({ href: `${SIGN_IN}?reason=deactivated`, locale: lang });
  }
  return { status: "saved" };
}
