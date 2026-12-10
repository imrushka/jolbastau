import type { NextAuthConfig } from "next-auth";

/** "Запомнить это устройство": stay signed in for 90 days (renewed on use). */
export const REMEMBER_DAYS = 90;
/** Without it, the session ends this many hours after signing in. */
export const SHORT_SESSION_HOURS = 12;

export const authConfig = {
  trustHost: true,
  pages: { signIn: "/login" },
  // The cookie lives as long as the longest allowed session; shorter sessions are
  // cut off in the jwt callback below.
  session: { strategy: "jwt", maxAge: REMEMBER_DAYS * 24 * 60 * 60 },
  providers: [],
  callbacks: {
    jwt: ({ token, user }) => {
      if (user) {
        token.role = user.role;
        token.remember = user.remember ?? false;
        token.loginAt = Date.now();
      }
      // Not remembered → expire after SHORT_SESSION_HOURS (returning null signs out).
      if (!token.remember && typeof token.loginAt === "number" && Date.now() - token.loginAt > SHORT_SESSION_HOURS * 3600_000) {
        return null;
      }
      return token;
    },
    session: ({ session, token }) => {
      if (session.user) {
        session.user.role = token.role as string;
        if (token.sub) session.user.id = token.sub;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
