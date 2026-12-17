import { describe, it, expect } from "vitest";
import { createDb } from "./db";
import { getOrAssign } from "./assign";
import { insertEvents } from "./events";
import { isValidAdminKey, buildStats, participantDetail, deleteParticipant } from "./admin";

describe("isValidAdminKey", () => {
  it("rejects when no key is configured", () => {
    expect(isValidAdminKey("anything", undefined)).toBe(false);
    expect(isValidAdminKey("anything", "")).toBe(false);
  });
  it("rejects wrong or missing keys", () => {
    expect(isValidAdminKey("wrong", "secret-key")).toBe(false);
    expect(isValidAdminKey(undefined, "secret-key")).toBe(false);
    expect(isValidAdminKey(null, "secret-key")).toBe(false);
  });
  it("accepts the exact configured key", () => {
    expect(isValidAdminKey("secret-key", "secret-key")).toBe(true);
  });
});

describe("buildStats", () => {
  it("reports totals, cell balance and recent participants", () => {
    const db = createDb(":memory:");
    const a = getOrAssign(db, "P1", { force: { surface: "serp", modality: "video" } });
    getOrAssign(db, "P2", { force: { surface: "chat", modality: "text" } });
    insertEvents(db, a.id, [
      { ts: 1, type: "unit_impression", payload: { packId: "delta-demo" } },
      { ts: 2, type: "task_complete", payload: { packId: "delta-demo" } },
    ]);
    db.prepare("UPDATE participants SET completed_at = datetime('now') WHERE id = ?").run(a.id);

    const stats = buildStats(db);
    expect(stats.totalParticipants).toBe(2);
    expect(stats.completed).toBe(1);
    expect(stats.eventsCount).toBe(2);
    expect(stats.cells).toHaveLength(12);
    const cell = stats.cells.find((c) => c.surface === "serp" && c.modality === "video")!;
    expect(cell.count).toBe(1);
    expect(cell.completed).toBe(1);
    expect(stats.recent[0].prolific_pid).toBeDefined();
    expect(stats.recent.find((r) => r.prolific_pid === "P1")!.events).toBe(2);
  });
});

describe("participantDetail", () => {
  it("returns the row, each submitted survey's answers, and the full event log in order", () => {
    const db = createDb(":memory:");
    const a = getOrAssign(db, "P1", { force: { surface: "serp", modality: "video" } });
    insertEvents(db, a.id, [
      { ts: 1, type: "consent_given" },
      { ts: 2, type: "survey_submit", payload: { name: "pre", answers: { age: "18-24", scale_1: "3" } } },
      { ts: 3, type: "video_play", payload: { packId: "delta-demo" } },
      { ts: 4, type: "survey_submit", payload: { name: "exposure_delta-demo", answers: { belief_post: "2" } } },
    ]);

    const d = participantDetail(db, a.id)!;
    expect(d.participant.prolific_pid).toBe("P1");
    expect(d.participant.surface).toBe("serp");
    expect(d.surveys.map((s) => s.name)).toEqual(["pre", "exposure_delta-demo"]);
    expect(d.surveys[0].answers).toEqual({ age: "18-24", scale_1: "3" });
    expect(d.events.map((e) => e.type)).toEqual(["consent_given", "survey_submit", "video_play", "survey_submit"]);
    expect(d.events[2].payload).toEqual({ packId: "delta-demo" });
  });

  it("returns null for an unknown participant", () => {
    const db = createDb(":memory:");
    expect(participantDetail(db, 999)).toBeNull();
  });
});

describe("deleteParticipant", () => {
  it("removes the participant and its events and leaves everyone else alone", () => {
    const db = createDb(":memory:");
    const a = getOrAssign(db, "P1", { force: { surface: "serp", modality: "video" } });
    const b = getOrAssign(db, "P2", { force: { surface: "serp", modality: "video" } });
    insertEvents(db, a.id, [{ ts: 1, type: "consent_given" }]);
    insertEvents(db, b.id, [{ ts: 1, type: "consent_given" }]);

    expect(deleteParticipant(db, a.id)).toBe(true);
    expect(participantDetail(db, a.id)).toBeNull();
    expect(buildStats(db).totalParticipants).toBe(1);
    expect(buildStats(db).eventsCount).toBe(1);
    expect(participantDetail(db, b.id)!.events).toHaveLength(1);
    // the pid is free again, so the same person can be re-assigned
    expect(getOrAssign(db, "P1", { force: { surface: "chat", modality: "text" } }).id).not.toBe(a.id);
  });

  it("reports false when there is nothing to delete", () => {
    const db = createDb(":memory:");
    expect(deleteParticipant(db, 42)).toBe(false);
  });
});
