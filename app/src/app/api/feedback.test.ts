import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { createDb, type Db } from "@/lib/db";
import { listFeedback, insertFeedback } from "@/lib/feedback";
import { TEST_COOKIE } from "@/lib/test-mode";
import { PID_COOKIE } from "@/lib/session";

// One in-memory database per test, shared by the routes under test.
let db: Db;
vi.mock("@/lib/db", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/db")>();
  return { ...mod, getDb: () => db };
});

import { POST as postFeedback } from "./feedback/route";
import { DELETE as deleteFeedbackRoute } from "./admin/feedback/[id]/route";

const ADMIN_KEY = "admin-key-for-tests";
const TEST_COOKIE_HEADER = `${TEST_COOKIE}=chat%3Acarousel`;

function post(body: unknown, cookie?: string, raw = false) {
  return new NextRequest("http://localhost/api/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}) },
    body: raw ? (body as string) : JSON.stringify(body),
  });
}

function del(id: string, key: string) {
  const req = new NextRequest(`http://localhost/api/admin/feedback/${id}?key=${encodeURIComponent(key)}`, {
    method: "DELETE",
  });
  return deleteFeedbackRoute(req, { params: Promise.resolve({ id }) });
}

beforeEach(() => {
  db = createDb(":memory:");
  process.env.ADMIN_KEY = ADMIN_KEY;
});
afterEach(() => {
  delete process.env.ADMIN_KEY;
});

describe("POST /api/feedback", () => {
  it("stores the note under the condition from the test cookie", async () => {
    const res = await postFeedback(post({ text: " caption lags ", page: "/task/1", topic: "bravo-demo" }, TEST_COOKIE_HEADER));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ok: true });
    const rows = listFeedback(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: body.id,
      surface: "chat",
      modality: "carousel",
      page: "/task/1",
      topic: "bravo-demo",
      text: "caption lags",
    });
  });

  it("refuses without the test cookie, even for a real participant", async () => {
    expect((await postFeedback(post({ text: "hi" }))).status).toBe(401);
    expect((await postFeedback(post({ text: "hi" }, `${PID_COOKIE}=1`))).status).toBe(401);
    expect(listFeedback(db)).toHaveLength(0);
  });

  it("rejects an empty note and malformed json", async () => {
    expect((await postFeedback(post({ text: "   " }, TEST_COOKIE_HEADER))).status).toBe(400);
    expect((await postFeedback(post("{not json", TEST_COOKIE_HEADER, true))).status).toBe(400);
    expect(listFeedback(db)).toHaveLength(0);
  });
});

describe("DELETE /api/admin/feedback/[id]", () => {
  it("removes the note with the right key and 404s otherwise", async () => {
    const id = insertFeedback(db, { surface: "serp", modality: "text" }, { text: "note" });
    expect((await del(String(id), "wrong")).status).toBe(404);
    expect(listFeedback(db)).toHaveLength(1);
    expect((await del("999", ADMIN_KEY)).status).toBe(404);
    expect((await del("abc", ADMIN_KEY)).status).toBe(404);
    const ok = await del(String(id), ADMIN_KEY);
    expect(ok.status).toBe(200);
    expect(listFeedback(db)).toHaveLength(0);
  });
});
