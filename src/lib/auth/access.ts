import { googleFailure } from "./google-return";
import { isPublicPath, safeNextPath, SIGN_IN, USERS } from "./paths";

export type SessionStatus =
  "signed-out" | "active" | "inactive" | "unavailable";

export type Access =
  | { type: "allow" }
  /** `to` has no language prefix; the caller adds it. */
  | { type: "redirect"; to: string; clearSession: boolean };

type Request = {
  status: SessionStatus;
  /** The page, without the language prefix. */
  path: string;
  /** The query string, with its "?", or "". */
  search: string;
  /** A server action, not a page visit. */
  action?: boolean;
};

const ALLOW: Access = { type: "allow" };

/**
 * Pages whose actions answer a refused person themselves (#129). Every action
 * used on these pages must check the caller itself. The exception is `signOut`
 * in the account menu, which only ends the caller's own session.
 */
const ACTION_PAGES: readonly string[] = [USERS];

function redirect(to: string, clearSession = false): Access {
  return { type: "redirect", to, clearSession };
}

function signInUrl(params: Record<string, string>): string {
  const query = new URLSearchParams(params).toString();
  return query ? `${SIGN_IN}?${query}` : SIGN_IN;
}

/** Who may open which page (#17). */
export function decideAccess({
  status,
  path,
  search,
  action,
}: Request): Access {
  if (action && ACTION_PAGES.includes(path)) return ALLOW;

  const isPublic = isPublicPath(path);
  const wanted = safeNextPath(`${path}${search}`);
  const next: Record<string, string> = wanted === "/" ? {} : { next: wanted };

  switch (status) {
    case "signed-out": {
      // Supabase can send a failed Google sign-in to the home address (#114).
      const reason =
        path === "/" ? googleFailure(new URLSearchParams(search)) : null;
      if (reason) return redirect(signInUrl({ reason }));
      return isPublic ? ALLOW : redirect(signInUrl(next));
    }
    case "active": {
      if (path !== SIGN_IN) return ALLOW;
      return redirect(safeNextPath(new URLSearchParams(search).get("next")));
    }
    case "inactive":
      if (isPublic && path !== SIGN_IN) return ALLOW;
      return redirect(signInUrl({ reason: "deactivated" }), true);
    case "unavailable":
      return isPublic
        ? ALLOW
        : redirect(signInUrl({ reason: "unavailable", ...next }));
  }
}
