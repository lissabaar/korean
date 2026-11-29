/**
 * "/reset-password" — where the link from the reset mail lands: Better Auth
 * checks the token and redirects here with `?token=…`, or with
 * `?error=INVALID_TOKEN` when the link is old or was used.
 *
 * Next.js page (server component): reads the address and hands the token to
 * the <PasswordReset/> form, which saves the new password.
 */

import type { Metadata } from "next";
import PasswordReset from "@/components/PasswordReset";

/** Personal one-time page: never indexed. */
export const metadata: Metadata = { title: "New password", robots: { index: false } };

/** The "choose a new password" form, with the token from the link. */
export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; error?: string }>;
}) {
  const { token, error } = await searchParams;
  return <PasswordReset step="reset" token={token} error={error} />;
}
