import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { EventBatchSchema, insertEvents } from "@/lib/events";
import { participantIdFromCookieHeader } from "@/lib/session";
import { testConditionFromCookieHeader } from "@/lib/test-mode";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  // test-mode runs are discarded, never stored
  if (testConditionFromCookieHeader(req.headers.get("cookie"))) {
    return NextResponse.json({ ok: true, test: true, inserted: 0 });
  }
  const participantId = participantIdFromCookieHeader(req.headers.get("cookie"));
  if (!participantId) return NextResponse.json({ error: "no session" }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const parsed = EventBatchSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid batch" }, { status: 400 });

  try {
    const n = insertEvents(getDb(), participantId, parsed.data.events);
    return NextResponse.json({ ok: true, inserted: n });
  } catch {
    return NextResponse.json({ error: "unknown participant" }, { status: 401 });
  }
}
