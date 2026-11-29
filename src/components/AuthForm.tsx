"use client";

/**
 * Sign-in / sign-up form: email + password, and "Continue with Google" when
 * Google keys are configured.
 *
 * React client component ("use client"): runs in the browser, so it can hold
 * state, react to clicks and call the API with fetch(). It cannot touch the
 * database or secret keys.
 *
 * Uses the Better Auth browser client (lib/auth-client.ts). After sign-in it
 * goes to the home page. After sign-up (and when sign-in says the address is
 * not confirmed yet) it shows "check your mail" with a button to send the
 * link again; the confirmation itself is by the link in the mail.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Logo from "@/components/Logo";
import { authClient, signIn, signUp } from "@/lib/auth-client";
import posthog from "posthog-js";

/**
 * `mode` picks sign-in or sign-up (sign-up also asks for an optional name).
 * `googleEnabled` shows "Continue with Google". `verifyLink` is set when the
 * person came from the link in the confirmation mail: "ok" shows "Email
 * confirmed, sign in", "bad" says the link was old (signing in sends a new one).
 */
export default function AuthForm({
  mode,
  googleEnabled,
  verifyLink,
}: {
  mode: "sign-in" | "sign-up";
  googleEnabled: boolean;
  verifyLink?: "ok" | "bad";
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Set once a confirmation mail was sent to this address: shows the "check your mail" panel. */
  const [mailSentTo, setMailSentTo] = useState<string | null>(null);
  /** Text under the "send again" button: confirmation or failure. */
  const [resendNote, setResendNote] = useState<string | null>(null);

  const isSignUp = mode === "sign-up";

  /** Ask Better Auth to mail a fresh confirmation link to `address`. */
  async function resendLink(address: string) {
    setResendNote(null);
    const result = await authClient.sendVerificationEmail({ email: address, callbackURL: "/sign-in?verified=1" });
    setResendNote(result.error ? "Could not send the mail. Try again in a minute." : "Sent. Check your inbox and spam folder.");
  }

  /**
   * Send the form to Better Auth; on success go home and re-read the session, on
   * failure show its message.
   */
  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);

    const result = isSignUp
      ? await signUp.email({ email, password, name: name || email })
      : await signIn.email({ email, password });

    setBusy(false);

    if (result.error) {
      // Sign-in with an address that was never confirmed: Better Auth mails a
      // new link by itself (sendOnSignIn), so just say so.
      if (result.error.code === "EMAIL_NOT_VERIFIED") {
        setMailSentTo(email);
        return;
      }
      setError(result.error.message ?? "That did not work. Try again.");
      return;
    }

    // Sign-up does not sign the person in until the address is confirmed.
    if (isSignUp) {
      posthog.capture("account_created", { signup_method: "email" });
      setMailSentTo(email);
      return;
    }

    posthog.capture("user_signed_in", { sign_in_method: "email" });
    router.push("/");
    router.refresh();
  }

  if (mailSentTo) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 py-10">
        <p className="mb-4">
          <Logo size="lg" />
        </p>
        <h1 className="mb-2 text-2xl font-bold tracking-tight">Check your email</h1>
        <p className="mb-6 text-sm text-muted">
          We sent a link to <span className="font-medium text-ink">{mailSentTo}</span>. Open it to
          confirm the address, then sign in here. It can take a minute; look in spam too.
        </p>
        <button
          type="button"
          onClick={() => resendLink(mailSentTo)}
          className="rounded-md border border-line bg-surface px-4 py-3 font-medium"
        >
          Send the link again
        </button>
        {resendNote && <p className="mt-3 text-sm text-muted">{resendNote}</p>}
        <p className="mt-6 text-sm text-muted">
          <Link href="/sign-in" className="text-celadon-deep underline underline-offset-4">
            Back to sign in
          </Link>
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 py-10">
      <p className="mb-4">
        <Logo size="lg" />
      </p>
      <h1 className="mb-1 text-2xl font-bold tracking-tight">
        {isSignUp ? "Make an account" : "Sign in"}
      </h1>
      <p className="mb-8 text-sm text-muted">
        {isSignUp
          ? "Free AI credits, and the words you already added come along."
          : "Pick up where your reviews left off. Words added without an account come along."}
      </p>

      {verifyLink === "ok" && (
        <p role="status" className="mb-6 flex items-start gap-2 rounded-md bg-celadon-soft px-3 py-2.5 text-sm text-celadon-deep">
          <i className="bi bi-check-circle-fill mt-0.5" aria-hidden />
          <span>
            <span className="font-medium">Email confirmed.</span> Now sign in with your email and
            password.
          </span>
        </p>
      )}
      {verifyLink === "bad" && (
        <p role="alert" className="mb-6 rounded-md bg-clay-soft px-3 py-2.5 text-sm text-clay">
          This confirmation link is older than an hour or was already used. Sign in below and we
          will send a fresh one.
        </p>
      )}

      {googleEnabled && (
        <>
          <button
            type="button"
            onClick={() => signIn.social({ provider: "google", callbackURL: "/" })}
            className="flex items-center justify-center gap-2 rounded-md border border-line bg-surface px-4 py-3 font-medium"
          >
            <i className="bi bi-google" aria-hidden />
            Continue with Google
          </button>
          <p className="my-4 text-center text-xs text-muted">or with email</p>
        </>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {isSignUp && (
          <Field
            label="Name"
            value={name}
            onChange={setName}
            type="text"
            autoComplete="name"
            required={false}
          />
        )}
        <Field
          label="Email"
          value={email}
          onChange={setEmail}
          type="email"
          autoComplete="email"
        />
        <Field
          label="Password"
          value={password}
          onChange={setPassword}
          type="password"
          autoComplete={isSignUp ? "new-password" : "current-password"}
          hint={isSignUp ? "At least 10 characters." : undefined}
        />
        {!isSignUp && (
          <Link href="/forgot-password" className="-mt-2 self-end text-sm text-muted underline underline-offset-4">
            Forgot password?
          </Link>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-md bg-clay-soft px-3 py-2 text-sm text-clay"
          >
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="mt-2 rounded-md bg-celadon-deep px-4 py-3 font-medium text-paper transition-opacity disabled:opacity-50"
        >
          {busy ? "Working…" : isSignUp ? "Create account" : "Sign in"}
        </button>
      </form>

      <p className="mt-6 text-sm text-muted">
        {isSignUp ? "Already have an account? " : "No account yet? "}
        <Link
          href={isSignUp ? "/sign-in" : "/sign-up"}
          className="text-celadon-deep underline underline-offset-4"
        >
          {isSignUp ? "Sign in" : "Make one"}
        </Link>
      </p>
    </main>
  );
}

/** A labelled input field used by the form. */
function Field({
  label,
  value,
  onChange,
  type,
  autoComplete,
  hint,
  required = true,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type: string;
  autoComplete: string;
  hint?: string;
  required?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete={autoComplete}
        required={required}
        className="rounded-md border border-line bg-surface px-3 py-2.5 text-base outline-none focus:border-celadon"
      />
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}
