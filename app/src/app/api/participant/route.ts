import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getOrAssign } from "@/lib/assign";
import { participantIdFromCookieHeader, PID_COOKIE } from "@/lib/session";
import { SURFACES, MODALITIES, type Condition } from "@/lib/conditions";
import { insertEvents } from "@/lib/events";
import { TEST_COOKIE, testConditionFromCookieHeader } from "@/lib/test-mode";

export const runtime = "nodejs";

const forceAllowed = () => process.env.NODE_ENV !== "production" || process.env.ALLOW_FORCE_CONDITION === "1";

export async function POST(req: NextRequest) {
  let body: {
    pid?: string;
    studyId?: string;
    sessionId?: string;
    force?: { surface?: string; modality?: string };
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const pid = (body.pid ?? "").trim();
  if (!pid || pid.length > 64) return NextResponse.json({ error: "missing pid" }, { status: 400 });

  let force: Condition | undefined;
  if (body.force && forceAllowed()) {
    const s = body.force.surface;
    const m = body.force.modality;
    if (SURFACES.includes(s as never) && MODALITIES.includes(m as never)) {
      force = { surface: s, modality: m } as Condition;
    }
  }

  const db = getDb();
  const row = getOrAssign(db, pid, { studyId: body.studyId, sessionId: body.sessionId, force });
  insertEvents(db, row.id, [{ ts: Date.now(), type: "consent_given" }]);

  const res = NextResponse.json({ surface: row.surface, modality: row.modality });
  res.cookies.set(PID_COOKIE, String(row.id), { httpOnly: true, sameSite: "lax", path: "/" });
  // starting a real session always leaves test mode, so a stale cookie from an
  // earlier researcher run cannot silently swallow a participant's data
  res.cookies.delete(TEST_COOKIE);
  return res;
}

export async function PATCH(req: NextRequest) {
  if (testConditionFromCookieHeader(req.headers.get("cookie"))) {
    return NextResponse.json({ ok: true, test: true });
  }
  const participantId = participantIdFromCookieHeader(req.headers.get("cookie"));
  if (!participantId) return NextResponse.json({ error: "no session" }, { status: 401 });
  const db = getDb();
  db.prepare("UPDATE participants SET completed_at = datetime('now') WHERE id = ? AND completed_at IS NULL").run(
    participantId
  );
  insertEvents(db, participantId, [{ ts: Date.now(), type: "study_complete" }]);
  return NextResponse.json({ ok: true });
}
