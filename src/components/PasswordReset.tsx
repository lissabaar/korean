"use client";

/**
 * Password reset forms, in two steps.
 *
 * React client component ("use client"): runs in the browser, holds the form
 * state and calls Better Auth through lib/auth-client.ts.
 *
 * - `step="request"` (page /forgot-password): asks for the email address and
 *   has Better Auth mail a one-time link (sendResetPassword in lib/auth.ts →
 *   lib/email.ts). It always answers "if there is an account, a mail is on
 *   its way", so the page cannot be used to find out who has an account.
 * - `step="reset"` (page /reset-password): the link in the mail lands here
 *   with `?token=…` (or `?error=INVALID_TOKEN` when the link is old or used).
 *   The person types a new password; Better Auth saves it, signs out other
 *   devices and marks the address as confirmed. Then they sign in.
 */

import { useState } from "react";
import Link from "next/link";
import Logo from "@/components/Logo";
import { authClient } from "@/lib/auth-client";

/** Minimum password length — the same as sign-up (minPasswordLength in lib/auth.ts). */
const MIN_PASSWORD = 10;

/**
 * One of the two reset steps. `token` and `error` come from the address of
 * /reset-password; they are unused on /forgot-password.
 */
export default function PasswordReset({
  step,
  token,
  error: linkError,
}: {
  step: "request" | "reset";
  token?: string;
  error?: string;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  /** The finished state: the mail was sent, or the password was changed. */
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Step 1: ask Better Auth to mail the link. */
  async function requestLink(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
    setBusy(false);
    if (result.error) {
      setError(result.error.message ?? "Could not send the mail. Try again in a minute.");
      return;
    }
    setDone(true);
  }

  /** Step 2: save the new password with the token from the link. */
  async function savePassword(event: React.FormEvent) {
    event.preventDefault();
    if (!token) return;
    setBusy(true);
    setError(null);
    const result = await authClient.resetPassword({ newPassword: password, token });
    setBusy(false);
    if (result.error) {
      setError(
        result.error.code === "INVALID_TOKEN"
          ? "This link is old or was already used. Ask for a new one."
          : (result.error.message ?? "That did not work. Try again."),
      );
      return;
    }
    setDone(true);
  }

  /** A link that is broken, expired or used: nothing to type, offer a new one. */
  const badLink = step === "reset" && (!token || Boolean(linkError));

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 py-10">
      <p className="mb-4">
        <Logo size="lg" />
      </p>

      {step === "request" && done && (
        <>
          <h1 className="mb-2 text-2xl font-bold tracking-tight">Check your email</h1>
          <p className="text-sm text-muted">
            If <span className="font-medium text-ink">{email}</span> has an account, a link to choose
            a new password is on its way. It works for one hour; look in spam too. Accounts made with
            Google have no password — use &ldquo;Continue with Google&rdquo;.
          </p>
        </>
      )}

      {step === "request" && !done && (
        <>
          <h1 className="mb-1 text-2xl font-bold tracking-tight">Forgot your password?</h1>
          <p className="mb-8 text-sm text-muted">We will email you a link to choose a new one.</p>
          <form onSubmit={requestLink} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">Email</span>
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                required
                className="rounded-md border border-line bg-surface px-3 py-2.5 text-base outline-none focus:border-celadon"
              />
            </label>
            <ErrorNote error={error} />
            <SubmitButton busy={busy} label="Send the link" />
          </form>
        </>
      )}

      {step === "reset" && badLink && (
        <>
          <h1 className="mb-2 text-2xl font-bold tracking-tight">This link does not work</h1>
          <p className="text-sm text-muted">It is older than an hour or was already used.</p>
          <Link href="/forgot-password" className="mt-6 text-celadon-deep underline underline-offset-4">
            Get a new link
          </Link>
        </>
      )}

      {step === "reset" && !badLink && done && (
        <>
          <h1 className="mb-2 text-2xl font-bold tracking-tight">Password changed</h1>
          <p className="text-sm text-muted">Sign in with the new password.</p>
          <Link
            href="/sign-in"
            className="mt-6 rounded-md bg-celadon-deep px-4 py-3 text-center font-medium text-paper"
          >
            Sign in
          </Link>
        </>
      )}

      {step === "reset" && !badLink && !done && (
        <>
          <h1 className="mb-8 text-2xl font-bold tracking-tight">Choose a new password</h1>
          <form onSubmit={savePassword} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">New password</span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                minLength={MIN_PASSWORD}
                required
                className="rounded-md border border-line bg-surface px-3 py-2.5 text-base outline-none focus:border-celadon"
              />
              <span className="text-xs text-muted">At least {MIN_PASSWORD} characters.</span>
            </label>
            <ErrorNote error={error} />
            <SubmitButton busy={busy} label="Save the password" />
          </form>
        </>
      )}

      <p className="mt-6 text-sm text-muted">
        <Link href="/sign-in" className="text-celadon-deep underline underline-offset-4">
          Back to sign in
        </Link>
      </p>
    </main>
  );
}

/** The red error line under a form (nothing when there is no error). */
function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-md bg-clay-soft px-3 py-2 text-sm text-clay">
      {error}
    </p>
  );
}

/** The form's main button; greyed out while the request is running. */
function SubmitButton({ busy, label }: { busy: boolean; label: string }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="mt-2 rounded-md bg-celadon-deep px-4 py-3 font-medium text-paper transition-opacity disabled:opacity-50"
    >
      {busy ? "Working…" : label}
    </button>
  );
}
