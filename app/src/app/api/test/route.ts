import { NextRequest, NextResponse } from "next/server";
import { isValidAdminKey } from "@/lib/admin";
import { CELLS } from "@/lib/conditions";
import { PID_COOKIE } from "@/lib/session";
import { TEST_COOKIE, formatCondition, parseCondition } from "@/lib/test-mode";

export const runtime = "nodejs";

// Enter test mode. Requires the admin key, so appending ?test=true to a
// participant link does nothing. Writes no database rows, here or later.
export async function POST(req: NextRequest) {
  let body: { key?: string; condition?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  // 404 rather than 403: an unauthorised caller learns nothing about the route.
  if (!isValidAdminKey(body.key)) return NextResponse.json({ error: "not found" }, { status: 404 });

  const condition = parseCondition(body.condition) ?? CELLS[0];
  const res = NextResponse.json({ ...condition, test: true });
  res.cookies.set(TEST_COOKIE, formatCondition(condition), { httpOnly: true, sameSite: "lax", path: "/" });
  res.cookies.delete(PID_COOKIE);
  return res;
}

// Leave test mode.
export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(TEST_COOKIE);
  return res;
}
