// POST /api/feedback — store a note from the site-wide feedback widget.
// Body: { message, pagePath, email? } -> RecordFeedbackResult JSON.
//
// Works signed out; lib/data attaches the grader's User.id when a session exists.
// A light per-IP rate limit (5 / 10 min) keeps drive-by spam out — per-IP rather
// than per-user because the widget deliberately accepts anonymous feedback.

import { NextResponse } from "next/server";
import { z } from "zod";
import { recordFeedback } from "@/lib/data";
import { rateLimit } from "@/lib/rate-limit";

const FEEDBACK_RATE_LIMIT = { limit: 5, windowMs: 10 * 60_000 }; // 5 notes / 10 min / IP

const BodySchema = z.object({
  message: z.string().trim().min(1).max(2000),
  // Sanity cap only — usePathname() always yields a real route, but the field is
  // client-supplied, so keep it from carrying arbitrary payloads.
  pagePath: z.string().trim().min(1).max(300),
  // Optional; an empty string (untouched input) is treated as absent.
  email: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().trim().email().max(200).optional(),
  ),
});

export async function POST(req: Request) {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });
  }

  // Per-IP limit. Behind Vercel's proxy the client is the first x-forwarded-for
  // hop; locally the header is absent and everything shares one bucket.
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!rateLimit(`feedback:${ip}`, FEEDBACK_RATE_LIMIT)) {
    return NextResponse.json(
      { ok: false, error: "rate_limited" },
      { status: 429 },
    );
  }

  const result = await recordFeedback(parsed.data);

  if (result.ok) return NextResponse.json(result, { status: 201 });
  return NextResponse.json(result, { status: 400 });
}
