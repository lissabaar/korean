"use client";

/**
 * The feedback form on /feedback: what kind of message (idea / problem /
 * other) and the text; posts to /api/feedback and thanks the person.
 *
 * React client component ("use client"): runs in the browser, holds the form
 * state and calls the API with fetch(). Only shown to signed-in users — the
 * page shows a sign-in prompt to anyone else.
 */

import { useState } from "react";
import posthog from "posthog-js";

/** The choices above the text box: value sent to the API and its label. */
const KINDS = [
  { value: "idea", label: "Idea", icon: "bi-lightbulb" },
  { value: "bug", label: "Something broke", icon: "bi-bug" },
  { value: "other", label: "Other", icon: "bi-chat" },
] as const;

/** `email` is shown so people know where the answer will come. `page` is where they came from. */
export default function FeedbackForm({ email, page }: { email: string; page: string | null }) {
  const [kind, setKind] = useState<(typeof KINDS)[number]["value"]>("idea");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  /** Send the message; on success show the thank-you note. */
  async function send(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const response = await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, message, page }),
    }).catch(() => null);
    setBusy(false);
    if (!response) return setError("No connection. Try again in a moment.");
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      return setError(data.error ?? "That did not work. Try again.");
    }
    posthog.capture("feedback_submitted", { feedback_kind: kind });
    setSent(true);
  }

  if (sent) {
    return (
      <div className="rounded-2xl border border-line bg-surface p-6">
        <p className="font-medium">
          <i className="bi bi-check-circle-fill mr-2 text-celadon-deep" aria-hidden />
          Thank you! Your message was sent.
        </p>
        <p className="mt-2 text-sm text-muted">If it needs an answer, it will come to {email}.</p>
        <button
          type="button"
          onClick={() => {
            setSent(false);
            setMessage("");
          }}
          className="mt-4 rounded-md border border-line px-4 py-2.5 text-sm"
        >
          Write another
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={send} className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="What is it about?">
        {KINDS.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={kind === option.value}
            onClick={() => setKind(option.value)}
            className={`rounded-md border px-3 py-2 text-sm ${
              kind === option.value ? "border-celadon bg-celadon-soft font-medium text-celadon-deep" : "border-line"
            }`}
          >
            <i className={`bi ${option.icon} mr-1.5`} aria-hidden />
            {option.label}
          </button>
        ))}
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Your message</span>
        <textarea
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          rows={7}
          maxLength={5000}
          required
          placeholder={
            kind === "bug"
              ? "What did you do, what happened, and what did you expect?"
              : "Any language is fine."
          }
          className="rounded-md border border-line bg-surface px-3 py-2.5 text-base outline-none focus:border-celadon"
        />
      </label>
      {error && (
        <p role="alert" className="rounded-md bg-clay-soft px-3 py-2 text-sm text-clay">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="self-start rounded-md bg-celadon-deep px-5 py-3 font-medium text-paper transition-opacity disabled:opacity-50"
      >
        {busy ? "Sending…" : "Send"}
      </button>
    </form>
  );
}
