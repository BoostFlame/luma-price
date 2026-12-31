import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";

import { routing } from "./i18n/routing";
import { decideAccess } from "./lib/auth/access";
import { splitLocale } from "./lib/auth/paths";
import { readSession, type Session } from "./lib/supabase/proxy";

const handleI18n = createMiddleware(routing);

const AUTH_COOKIE = /^sb-.*-auth-token/;

function withSession(response: NextResponse, session: Session) {
  for (const { name, value, options } of session.cookies) {
    response.cookies.set(name, value, options);
  }
  for (const [name, value] of Object.entries(session.headers)) {
    response.headers.set(name, value);
  }
  return response;
}

/**
 * Runs before every page: renews the session, picks the language, then lets
 * only active accounts past sign-in and password reset (#17).
 */
export async function proxy(request: NextRequest) {
  // First, so the language step passes the renewed cookies on to the page.
  const session = await readSession(request);

  const intl = handleI18n(request);
  if (intl.headers.has("location")) return withSession(intl, session);

  const { locale, path } = splitLocale(request.nextUrl.pathname);
  const access = decideAccess({
    status: session.status,
    path,
    search: request.nextUrl.search,
    // A redirect from here reaches the form as a failed save, so on Users the
    // action answers instead (#129).
    action: request.method === "POST" && request.headers.has("next-action"),
  });
  if (access.type === "allow") return withSession(intl, session);

  const prefix = locale === routing.defaultLocale ? "" : `/${locale}`;
  const to = access.to === "/" ? prefix || "/" : `${prefix}${access.to}`;
  const response = withSession(
    NextResponse.redirect(new URL(to, request.url)),
    session,
  );

  if (access.clearSession) {
    const names = [
      ...request.cookies.getAll().map((cookie) => cookie.name),
      ...session.cookies.map((cookie) => cookie.name),
    ];
    for (const name of names) {
      if (AUTH_COOKIE.test(name)) response.cookies.delete(name);
    }
  }
  return response;
}

export const config = {
  // Every path is checked, dotted ones too, except API routes, Next internals,
  // design previews and the favicon. A new public file (manifest, service
  // worker, icons) must be added here.
  matcher: [
    "/((?!(?:api|trpc|_next|_vercel|designs)(?:/|$)|favicon\\.ico$).*)",
  ],
};
