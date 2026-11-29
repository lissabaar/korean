/**
 * POST /api/feedback — a signed-in user sends an idea, a bug report or any
 * message to the owner.
 *
 * Route handler (server only). Called by <FeedbackForm/> on /feedback. Only
 * real accounts may send (anonymous visitors get 403: the owner wants an
 * address to answer, and it keeps spam out). The message is saved in the
 * Feedback table first, then mailed (lib/email.ts sendFeedbackMail) with the
 * user's address as Reply-To. A mail failure is logged, not shown as an
 * error — the message is already stored.
 *
 * Body: { kind: "idea" | "bug" | "other", message: string, page?: string }.
 */

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { sendFeedbackMail } from "@/lib/email";
import { getSession } from "@/lib/session";

/** The kinds the form offers; anything else is stored as "other". */
const KINDS = new Set(["idea", "bug", "other"]);
/** Longest message accepted, in characters. */
const MAX_LENGTH = 5000;
/** At most this many messages per user per day — a guard against floods. */
const DAILY_LIMIT = 10;

/** Store and mail one message. */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const user = session.user as typeof session.user & { isAnonymous?: boolean | null };
  if (user.isAnonymous) {
    return NextResponse.json({ error: "Create an account or sign in to send feedback." }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as { kind?: unknown; message?: unknown; page?: unknown };
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (message.length < 3) return NextResponse.json({ error: "Write a few words first." }, { status: 400 });
  if (message.length > MAX_LENGTH) {
    return NextResponse.json({ error: `Please keep it under ${MAX_LENGTH} characters.` }, { status: 400 });
  }
  const kind = typeof body.kind === "string" && KINDS.has(body.kind) ? body.kind : "other";
  const page = typeof body.page === "string" && body.page.startsWith("/") ? body.page.slice(0, 200) : null;

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const sentToday = await prisma.feedback.count({ where: { userId: user.id, createdAt: { gte: since } } });
  if (sentToday >= DAILY_LIMIT) {
    return NextResponse.json({ error: "That is a lot of messages for one day — try again tomorrow." }, { status: 429 });
  }

  const saved = await prisma.feedback.create({ data: { userId: user.id, kind, message, page } });

  try {
    await sendFeedbackMail({ fromEmail: user.email, fromName: user.name ?? null, kind, message, page });
    await prisma.feedback.update({ where: { id: saved.id }, data: { mailed: true } });
  } catch (error) {
    console.error("[feedback] mail failed (message is stored):", error);
  }

  return NextResponse.json({ ok: true });
}
