/**
 * How the login cookies are written, by the proxy and by server code. They last
 * 400 days (the longest browsers allow) and are renewed on use, so people stay
 * signed in (AC-5.7). Not httpOnly: that is Supabase's standard setup, so the
 * browser client can use the session.
 */
export const authCookieOptions = {
  path: "/",
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  maxAge: 400 * 24 * 60 * 60,
} as const;
