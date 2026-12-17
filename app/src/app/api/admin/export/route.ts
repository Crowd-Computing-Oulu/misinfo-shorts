import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { isValidAdminKey } from "@/lib/admin";
import { buildExports } from "@/lib/export";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const key = req.nextUrl.searchParams.get("key");
  if (!isValidAdminKey(key)) return new NextResponse(null, { status: 404 });

  const file = req.nextUrl.searchParams.get("file");
  const { participantsCsv, eventsCsv } = buildExports(getDb());
  const body = file === "events" ? eventsCsv : file === "participants" ? participantsCsv : null;
  if (!body) return new NextResponse(null, { status: 404 });

  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file}.csv"`,
    },
  });
}
