/**
 * "/feedback" — send the owner an idea, a problem or any message.
 *
 * Next.js page (server component) in the (app) group (nav bar, footer).
 * Signed-in users get <FeedbackForm/>; anonymous visitors are asked to sign
 * in first (the owner wants an address to answer, and it keeps spam out).
 * `?from=/review` (set by the links to this page) is passed on so a bug
 * report says where it happened.
 */

import Link from "next/link";
import FeedbackForm from "@/components/FeedbackForm";
import { currentUser } from "@/lib/session";

// Personal page: kept out of search results (see also app/robots.ts).
export const metadata = { title: "Feedback", robots: { index: false } };

/** The form, or a sign-in prompt for visitors without an account. */
export default async function FeedbackPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const user = await currentUser();
  if (!user) return null;
  const { from } = await searchParams;
  const anonymous = Boolean((user as { isAnonymous?: boolean | null }).isAnonymous);

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="max-w-2xl">
        <h1 className="text-2xl font-bold tracking-tight">Feedback</h1>
        <p className="mt-2 mb-6 text-muted">
          Ideas, missing words, something that broke — every message is read.
        </p>
        {anonymous ? (
          <div className="rounded-2xl border border-line bg-surface p-6">
            <p>To send feedback, create an account or sign in — so there is an address to answer.</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link href="/sign-up" className="rounded-md bg-celadon-deep px-4 py-2.5 text-sm font-medium text-paper">
                Create account
              </Link>
              <Link href="/sign-in" className="rounded-md border border-line px-4 py-2.5 text-sm">
                Sign in
              </Link>
            </div>
          </div>
        ) : (
          <FeedbackForm email={user.email} page={from?.startsWith("/") ? from : null} />
        )}
      </div>
    </main>
  );
}
