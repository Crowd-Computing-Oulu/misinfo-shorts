import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { FeedbackSchema, insertFeedback } from "@/lib/feedback";
import { testConditionFromCookieHeader } from "@/lib/test-mode";

export const runtime = "nodejs";

// A tester's note from the test-mode banner. The one write a test run makes,
// and only to the feedback table. The condition is read from the cookie, so
// the note is filed under the cell the tester was actually in.
export async function POST(req: NextRequest) {
  const condition = testConditionFromCookieHeader(req.headers.get("cookie"));
  if (!condition) return NextResponse.json({ error: "not in test mode" }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const parsed = FeedbackSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid feedback" }, { status: 400 });

  const id = insertFeedback(getDb(), condition, parsed.data);
  return NextResponse.json({ ok: true, id });
}
