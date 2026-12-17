import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { isValidAdminKey } from "@/lib/admin";
import { deleteFeedback } from "@/lib/feedback";

export const runtime = "nodejs";

// Removes one tester note. 404 for a bad key as well as a bad id, so an
// unauthorised caller learns nothing.
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isValidAdminKey(req.nextUrl.searchParams.get("key"))) return new NextResponse(null, { status: 404 });
  const id = Number((await params).id);
  if (!Number.isInteger(id) || !deleteFeedback(getDb(), id)) return new NextResponse(null, { status: 404 });
  return NextResponse.json({ ok: true, id });
}
