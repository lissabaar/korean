/**
 * Sending e-mail (library module, server only).
 *
 * Three mails: the "confirm your address" link and the "reset your password"
 * link (both called from lib/auth.ts), and a user's feedback sent to the
 * owner (from /api/feedback). Mail goes out through
 * Resend's HTTP API with a plain fetch — no SDK to install. The sender
 * address must belong to a domain verified in Resend (haniword.com).
 *
 * Environment: RESEND_API_KEY (secret, set in Vercel), EMAIL_FROM (optional,
 * default "HANIWORD <no-reply@haniword.com>").
 *
 * Resend's free tier allows 100 mails a day and 3 000 a month; when it is
 * used up, sending fails and the error is logged (the user can ask for a new
 * link from the sign-in page later).
 */

import { SITE_NAME } from "@/lib/site";

/** The "From" header of every mail: the name people see and the address. */
const EMAIL_FROM = process.env.EMAIL_FROM ?? `${SITE_NAME} <no-reply@haniword.com>`;

/** Escape text before it goes into the HTML body of a mail. */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Send one mail through Resend. Throws when the key is missing or Resend
 * refuses, so the caller decides what to tell the user.
 */
async function sendMail(options: { to: string; subject: string; html: string; text: string; replyTo?: string }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("RESEND_API_KEY is not set");

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: EMAIL_FROM,
      to: options.to,
      subject: options.subject,
      html: options.html,
      text: options.text,
      ...(options.replyTo ? { reply_to: options.replyTo } : {}),
    }),
  });
  if (!response.ok) {
    throw new Error(`Resend answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
  }
}

/**
 * The "confirm your e-mail" mail. `url` is Better Auth's one-time link
 * (valid for an hour); opening it marks the address as confirmed.
 */
export async function sendVerificationMail(to: string, url: string) {
  const safeUrl = escapeHtml(url);
  await sendMail({
    to,
    subject: `Confirm your email for ${SITE_NAME}`,
    text: `Confirm your email to start using ${SITE_NAME}:\n\n${url}\n\nThe link works for one hour. If you did not sign up, just ignore this mail.`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;color:#1c2b25">
  <h2 style="margin:0 0 12px">Confirm your email</h2>
  <p>Press the button to start using ${escapeHtml(SITE_NAME)}.</p>
  <p><a href="${safeUrl}" style="display:inline-block;background:#3c5f52;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">Confirm email</a></p>
  <p style="font-size:13px;color:#5c6b64">The link works for one hour. If you did not sign up, just ignore this mail.</p>
  <p style="font-size:12px;color:#8a968f;word-break:break-all">${safeUrl}</p>
</div>`,
  });
}

/**
 * The "reset your password" mail. `url` is Better Auth's one-time link
 * (valid for an hour): it checks the token and lands on /reset-password,
 * where the new password is typed.
 */
export async function sendPasswordResetMail(to: string, url: string) {
  const safeUrl = escapeHtml(url);
  await sendMail({
    to,
    subject: `Reset your ${SITE_NAME} password`,
    text: `Someone (hopefully you) asked to reset the password for ${SITE_NAME}. Choose a new one here:\n\n${url}\n\nThe link works for one hour. If it was not you, ignore this mail: your password stays the same.`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;color:#1c2b25">
  <h2 style="margin:0 0 12px">Reset your password</h2>
  <p>Press the button to choose a new password for ${escapeHtml(SITE_NAME)}.</p>
  <p><a href="${safeUrl}" style="display:inline-block;background:#3c5f52;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">Choose a new password</a></p>
  <p style="font-size:13px;color:#5c6b64">The link works for one hour. If you did not ask for this, ignore this mail: your password stays the same.</p>
  <p style="font-size:12px;color:#8a968f;word-break:break-all">${safeUrl}</p>
</div>`,
  });
}

/**
 * Where feedback goes: FEEDBACK_TO, else feedback@haniword.com — which
 * Resend receives and /api/inbound forwards to the owner's inbox (owner's
 * choice: one branded address she can filter on). That is two sends per
 * message on Resend's 100/day; set FEEDBACK_TO to her own address to skip
 * the hop.
 */
const FEEDBACK_TO = process.env.FEEDBACK_TO ?? "feedback@haniword.com";

/**
 * A user's feedback, mailed to the owner. Reply-To is the user's address, so
 * "Reply" in the owner's mail answers them directly.
 */
export async function sendFeedbackMail(options: {
  fromEmail: string;
  fromName: string | null;
  kind: string;
  message: string;
  page: string | null;
}) {
  const who = options.fromName && options.fromName !== options.fromEmail
    ? `${options.fromName} <${options.fromEmail}>`
    : options.fromEmail;
  const lines = [
    `From: ${who}`,
    `Type: ${options.kind}`,
    ...(options.page ? [`Page: ${options.page}`] : []),
    "",
    options.message,
  ];
  await sendMail({
    to: FEEDBACK_TO,
    replyTo: options.fromEmail,
    subject: `[${SITE_NAME} feedback · ${options.kind}] ${options.message.replace(/\s+/g, " ").slice(0, 60)}`,
    text: lines.join("\n"),
    html: `<div style="font-family:system-ui,sans-serif;color:#1c2b25">
  <p style="color:#5c6b64;font-size:13px">${lines.slice(0, -2).map(escapeHtml).join("<br>")}</p>
  <p style="white-space:pre-wrap">${escapeHtml(options.message)}</p>
</div>`,
  });
}
