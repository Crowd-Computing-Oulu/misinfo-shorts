import { describe, it, expect } from "vitest";
import { createDb } from "./db";
import { getOrAssign } from "./assign";
import { insertEvents } from "./events";
import { participantIdFromCookieHeader, PID_COOKIE } from "./session";

describe("insertEvents", () => {
  it("stores a batch with client and server timestamps", () => {
    const db = createDb(":memory:");
    const p = getOrAssign(db, "PID-1");
    const n = insertEvents(db, p.id, [
      { ts: 1000, type: "page_view", payload: { path: "/" } },
      { ts: 2000, type: "video_play" },
    ]);
    expect(n).toBe(2);
    const rows = db.prepare("SELECT * FROM events ORDER BY id").all() as {
      participant_id: number;
      ts_client: number;
      ts_server: number;
      type: string;
      payload_json: string | null;
    }[];
    expect(rows).toHaveLength(2);
    expect(rows[0].participant_id).toBe(p.id);
    expect(rows[0].ts_client).toBe(1000);
    expect(rows[0].ts_server).toBeGreaterThan(0);
    expect(JSON.parse(rows[0].payload_json!)).toEqual({ path: "/" });
    expect(rows[1].type).toBe("video_play");
    expect(rows[1].payload_json).toBeNull();
  });

  it("rejects unknown participant ids", () => {
    const db = createDb(":memory:");
    expect(() => insertEvents(db, 999, [{ ts: 1, type: "page_view" }])).toThrow();
  });
});

describe("participantIdFromCookieHeader", () => {
  it("parses the pid cookie", () => {
    expect(participantIdFromCookieHeader(`foo=bar; ${PID_COOKIE}=42; x=y`)).toBe(42);
  });
  it("returns null when missing or malformed", () => {
    expect(participantIdFromCookieHeader(null)).toBeNull();
    expect(participantIdFromCookieHeader("foo=bar")).toBeNull();
    expect(participantIdFromCookieHeader(`${PID_COOKIE}=abc`)).toBeNull();
  });
});
