/**
 * Authentication.
 *
 * Better Auth rather than NextAuth: as of 2026 the Auth.js project has
 * merged into Better Auth and its own maintainers point new projects here.
 * next-auth v5 is also still published as a beta.
 *
 * Sessions live in our own Postgres via the Prisma adapter, so there is no
 * third party holding user records.
 *
 * The Session, Account and Verification models are NOT written by hand —
 * run `npx auth generate` to emit the ones matching the
 * installed version, then `npx prisma migrate dev`. Hand-written copies
 * drift from what the library expects and fail in confusing ways.
 */

import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { anonymous } from "better-auth/plugins";
import { prisma } from "./db";
import { sendPasswordResetMail, sendVerificationMail } from "./email";
import { moveAnonymousData } from "./words/merge-anonymous";

/**
 * Origins allowed to call the auth endpoints. Better Auth rejects any other
 * with "Invalid origin". BETTER_AUTH_URL covers the main address; the Vercel
 * variables cover the production domain and per-deployment preview URLs, so
 * a wrong or stale BETTER_AUTH_URL cannot lock everyone out.
 */
export const googleEnabled = Boolean(
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
);

const trustedOrigins = [
  process.env.BETTER_AUTH_URL,
  process.env.VERCEL_PROJECT_PRODUCTION_URL,
  process.env.VERCEL_BRANCH_URL,
  process.env.VERCEL_URL,
]
  .filter((value): value is string => Boolean(value))
  .map((value) => (value.startsWith("http") ? value : `https://${value}`).replace(/\/+$/, ""));

/**
 * The site's own address — used for OAuth redirect URIs, so it must be the
 * public one. On Vercel production it comes from Vercel itself, so a
 * BETTER_AUTH_URL copied from a local .env (localhost) cannot send Google
 * sign-ins back to someone's laptop.
 */
const baseURL =
  process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.BETTER_AUTH_URL;

export const auth = betterAuth({
  baseURL,
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  trustedOrigins,

  // Google sign-in, switched on only when its keys are configured. The
  // redirect URI to register in Google Cloud is
  //   <site>/api/auth/callback/google
  socialProviders: googleEnabled
    ? {
        google: {
          clientId: process.env.GOOGLE_CLIENT_ID!,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
        },
      }
    : {},

  // Signing in with Google using the email of an existing password account
  // joins the two instead of failing. Google has verified the address.
  account: {
    accountLinking: { enabled: true, trustedProviders: ["google"] },
  },

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    // A password account cannot sign in until its address is confirmed by the
    // link mailed below (lib/email.ts). Google accounts arrive confirmed;
    // anonymous visitors never use this path. Accounts that existed before
    // this was switched on were marked confirmed by a migration.
    requireEmailVerification: true,

    // "Forgot password": /forgot-password asks for the mail, the link lands
    // on /reset-password with a one-time token (one hour).
    resetPasswordTokenExpiresIn: 60 * 60,
    sendResetPassword: async ({ user, url }) => {
      try {
        await sendPasswordResetMail(user.email, url);
      } catch (error) {
        // The page always says "if the address has an account, a mail is on
        // its way", so a failure here is only logged.
        console.error("[email] password reset mail failed:", error);
      }
    },
    // A new password signs out every other device (someone may have known
    // the old one).
    revokeSessionsOnPasswordReset: true,
    // Opening the link proved the person owns the mailbox, so the address
    // counts as confirmed too — otherwise an unconfirmed account would reset
    // its password and still be unable to sign in.
    onPasswordReset: async ({ user }) => {
      await prisma.user.update({ where: { id: user.id }, data: { emailVerified: true } });
    },
  },

  emailVerification: {
    // Mail the link right after sign-up, and again when someone tries to sign
    // in with an address that is still unconfirmed (so a lost mail is not a
    // dead end).
    sendOnSignUp: true,
    sendOnSignIn: true,
    // Do NOT sign in by the link itself: the person signs in on the form
    // afterwards, in the browser that still holds the anonymous session, so
    // the words added before sign-up are carried over (anonymous plugin).
    autoSignInAfterVerification: false,
    expiresIn: 60 * 60,
    sendVerificationEmail: async ({ user, url }) => {
      try {
        // Wherever the request came from (sign-up, a sign-in attempt, "send
        // again"), the link always ends on the sign-in page with a "confirmed,
        // now sign in" note — not on the home page, where the person would
        // look signed out. On a bad or old link Better Auth adds &error=….
        const link = new URL(url);
        link.searchParams.set("callbackURL", "/sign-in?verified=1");
        await sendVerificationMail(user.email, link.toString());
      } catch (error) {
        // Never break sign-up because of mail trouble; the sign-in page can
        // send a fresh link.
        console.error("[email] verification mail failed:", error);
      }
    },
  },

  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
  },

  user: {
    // App-specific columns on the user row. Declared here so Better Auth
    // knows about them; they still need to exist in schema.prisma.
    additionalFields: {
      explanationLang: { type: "string", defaultValue: "EN", input: false },
      desiredRetention: { type: "number", defaultValue: 0.9, input: false },
      hideTranslationAfterStability: {
        type: "number",
        defaultValue: 60,
        input: false,
      },
    },
  },

  plugins: [
    // "Try without an account": a real user row flagged isAnonymous, so the
    // whole app works unchanged — except AI, which ai-budget.ts refuses.
    anonymous({
      emailDomainName: "anonymous.hangugo.invalid",
      // The plugin deletes the anonymous user right after this hook, and
      // all data cascades from User — move it first.
      onLinkAccount: async ({ anonymousUser, newUser }) => {
        await moveAnonymousData(prisma, anonymousUser.user.id, newUser.user.id);
      },
    }),
    // Must come last: it lets server actions set the session cookie.
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;
