import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { TEST_COOKIE } from "@/lib/test-mode";
import { PID_COOKIE } from "@/lib/session";

// Any database access inside a test-mode request is the bug this suite exists
// to catch, so the module is replaced with one that refuses to be used.
vi.mock("@/lib/db", () => ({
  getDb: () => {
    throw new Error("test-mode request touched the database");
  },
  createDb: () => {
    throw new Error("test-mode request touched the database");
  },
}));

import { POST as testEnter, DELETE as testExit } from "./test/route";
import { POST as postEvents } from "./events/route";
import { POST as postSurvey } from "./survey/route";
import { PATCH as patchParticipant } from "./participant/route";

const ADMIN_KEY = "admin-key-for-tests";
const TEST_COOKIE_HEADER = `${TEST_COOKIE}=serp%3Avideo`;

function jsonRequest(path: string, body: unknown, cookie?: string) {
  return new NextRequest(`http://localhost${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  process.env.ADMIN_KEY = ADMIN_KEY;
});
afterEach(() => {
  delete process.env.ADMIN_KEY;
});

describe("POST /api/test", () => {
  it("sets the test cookie and clears any participant cookie", async () => {
    const res = await testEnter(jsonRequest("/api/test", { key: ADMIN_KEY, condition: "chat:carousel" }));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ surface: "chat", modality: "carousel", test: true });
    expect(res.cookies.get(TEST_COOKIE)?.value).toBe("chat:carousel");
    expect(res.cookies.get(PID_COOKIE)?.value).toBe("");
  });

  it("falls back to the first cell when the condition is missing or invalid", async () => {
    const res = await testEnter(jsonRequest("/api/test", { key: ADMIN_KEY, condition: "serp:hologram" }));
    expect(res.cookies.get(TEST_COOKIE)?.value).toBe("serp:video");
  });

  it("refuses a wrong key without revealing the route", async () => {
    const res = await testEnter(jsonRequest("/api/test", { key: "guess", condition: "serp:video" }));
    expect(res.status).toBe(404);
    expect(res.cookies.get(TEST_COOKIE)).toBeUndefined();
  });

  it("refuses when no admin key is configured at all", async () => {
    delete process.env.ADMIN_KEY;
    const res = await testEnter(jsonRequest("/api/test", { key: "", condition: "serp:video" }));
    expect(res.status).toBe(404);
    expect(res.cookies.get(TEST_COOKIE)).toBeUndefined();
  });

  it("clears the cookie on exit", async () => {
    const res = await testExit();
    expect(res.cookies.get(TEST_COOKIE)?.value).toBe("");
  });
});

describe("write endpoints under a test cookie", () => {
  it("accepts events without storing them", async () => {
    const req = jsonRequest("/api/events", { events: [{ ts: 1, type: "video_play" }] }, TEST_COOKIE_HEADER);
    const res = await postEvents(req);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true, test: true, inserted: 0 });
  });

  it("accepts a survey submission without storing it", async () => {
    const req = jsonRequest("/api/survey", { name: "pre", answers: { age: "18-24" } }, TEST_COOKIE_HEADER);
    const res = await postSurvey(req);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true, test: true });
  });

  it("accepts completion without marking anyone complete", async () => {
    const req = new NextRequest("http://localhost/api/participant", {
      method: "PATCH",
      headers: { cookie: TEST_COOKIE_HEADER },
    });
    const res = await patchParticipant(req);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true, test: true });
  });

  it("still rejects a request that carries neither cookie", async () => {
    const res = await postSurvey(jsonRequest("/api/survey", { name: "pre", answers: {} }));
    expect(res.status).toBe(401);
  });
});
