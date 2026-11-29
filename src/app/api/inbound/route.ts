/**
 * POST /api/inbound — Resend calls this when mail arrives at an address on
 * haniword.com (support@, hello@, anything@): it forwards the mail to the
 * owner's own inbox, so people can write to a branded address for free.
 *
 * Route handler (server only). Resend receives the mail (MX record of
 * haniword.com → Resend), then sends an `email.received` event here, signed
 * with the webhook's secret. We check the signature (so nobody else can make
 * us send mail), then ask Resend to forward the original message unchanged.
 * Replying from Gmail goes straight to the sender's own address.
 *
 * Environment: RESEND_API_KEY, RESEND_WEBHOOK_SECRET (the webhook's signing
 * secret, whsec_…), INBOUND_FORWARD_TO (where to forward; the owner's mail),
 * EMAIL_FROM (sender of the forward). Each forward counts as one sent mail
 * on Resend's free tier (100 a day, shared with confirmation mails).
 */

import { Resend } from "resend";
import { SITE_NAME } from "@/lib/site";

/** Same sender as the app's other mail (lib/email.ts). */
const EMAIL_FROM = process.env.EMAIL_FROM ?? `${SITE_NAME} <no-reply@haniword.com>`;

/**
 * Handle one webhook call: verify it, forward `email.received`, ignore the
 * rest. Answers 200 quickly so Resend does not retry a handled event.
 */
export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  const forwardTo = process.env.INBOUND_FORWARD_TO;
  const key = process.env.RESEND_API_KEY;
  if (!secret || !forwardTo || !key) {
    return Response.json({ error: "inbound mail is not configured" }, { status: 503 });
  }

  const resend = new Resend(key);
  const payload = await request.text();

  // Resend signs webhooks the Svix way: id, timestamp and signature headers.
  let event;
  try {
    event = resend.webhooks.verify({
      payload,
      headers: {
        id: request.headers.get("svix-id") ?? "",
        timestamp: request.headers.get("svix-timestamp") ?? "",
        signature: request.headers.get("svix-signature") ?? "",
      },
      webhookSecret: secret,
    });
  } catch {
    return Response.json({ error: "bad signature" }, { status: 401 });
  }

  if (event.type !== "email.received") return Response.json({ ok: true });

  // Forward the original message as it is (passthrough): attachments and
  // the sender's Reply-To come along, so "Reply" in Gmail answers them.
  const { error } = await resend.emails.receiving.forward(
    { emailId: event.data.email_id, to: forwardTo, from: EMAIL_FROM },
    // The event id makes a retried webhook forward the mail only once.
    { idempotencyKey: `forward-${request.headers.get("svix-id") ?? event.data.email_id}` },
  );
  if (error) {
    console.error("[inbound] forward failed:", error);
    // 500 so Resend retries later (e.g. the daily limit or a hiccup).
    return Response.json({ error: "forward failed" }, { status: 500 });
  }
  return Response.json({ ok: true });
}
