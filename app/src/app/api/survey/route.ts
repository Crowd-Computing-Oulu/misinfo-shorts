import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { insertEvents } from "@/lib/events";
import { participantIdFromCookieHeader } from "@/lib/session";
import { testConditionFromCookieHeader } from "@/lib/test-mode";

export const runtime = "nodejs";

const SurveySchema = z.object({
  name: z.string().min(1).max(64),
  answers: z.record(z.string(), z.string()),
});

export async function POST(req: NextRequest) {
  // test-mode runs are discarded, never stored
  if (testConditionFromCookieHeader(req.headers.get("cookie"))) {
    return NextResponse.json({ ok: true, test: true });
  }
  const participantId = participantIdFromCookieHeader(req.headers.get("cookie"));
  if (!participantId) return NextResponse.json({ error: "no session" }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const parsed = SurveySchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid survey" }, { status: 400 });

  try {
    insertEvents(getDb(), participantId, [
      { ts: Date.now(), type: "survey_submit", payload: { name: parsed.data.name, answers: parsed.data.answers } },
    ]);
  } catch {
    return NextResponse.json({ error: "unknown participant" }, { status: 401 });
  }
  return NextResponse.json({ ok: true });
}
