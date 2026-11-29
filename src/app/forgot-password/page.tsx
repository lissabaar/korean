/**
 * "/forgot-password" — asks for the email address and mails a link to choose
 * a new password.
 *
 * Next.js page (server component). Outside the (app) group like /sign-in: no
 * navigation bar, no anonymous session. The form is <PasswordReset/>.
 */

import type { Metadata } from "next";
import PasswordReset from "@/components/PasswordReset";

/** Not worth indexing: a utility page. */
export const metadata: Metadata = { title: "Forgot password", robots: { index: false } };

/** The "send me a reset link" form. */
export default function ForgotPasswordPage() {
  return <PasswordReset step="request" />;
}
