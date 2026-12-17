import { describe, it, expect } from "vitest";
import { createDb } from "./db";
import { getOrAssign } from "./assign";
import { insertEvents } from "./events";
import { buildExports } from "./export";

function seed() {
  const db = createDb(":memory:");
  const p = getOrAssign(db, "PID-X", { force: { surface: "serp", modality: "video" } });
  insertEvents(db, p.id, [
    { ts: 1000, type: "unit_impression", payload: { packId: "delta-demo" } },
    { ts: 5000, type: "task_complete", payload: { packId: "delta-demo" } }, // 4 s dwell -> flag
    { ts: 10000, type: "unit_impression", payload: { packId: "bravo-demo" } },
    { ts: 30000, type: "task_complete", payload: { packId: "bravo-demo" } },
    { ts: 31000, type: "survey_submit", payload: { name: "post", answers: { attention_check: "2" } } },
    { ts: 32000, type: "study_complete" },
  ]);
  db.prepare("UPDATE participants SET completed_at = datetime('now') WHERE id = ?").run(p.id);
  return db;
}

describe("buildExports", () => {
  it("produces participants csv with condition, completion and quality flags", () => {
    const { participantsCsv } = buildExports(seed());
    const [header, row] = participantsCsv.trim().split("\n");
    expect(header).toBe(
      "participant_id,prolific_pid,surface,modality,created_at,completed_at,completed,attention_check_passed,min_dwell_flag,units_seen"
    );
    const cols = row.split(",");
    expect(cols[1]).toBe("PID-X");
    expect(cols[2]).toBe("serp");
    expect(cols[3]).toBe("video");
    expect(cols[6]).toBe("1"); // completed
    expect(cols[7]).toBe("1"); // attention check passed
    expect(cols[8]).toBe("1"); // min dwell flag raised (4 s task)
    expect(cols[9]).toBe("2"); // the unit was seen in two topics
  });

  it("counts units_seen once per topic, and 0 for someone who never saw one", () => {
    const db = createDb(":memory:");
    const a = getOrAssign(db, "PID-A", { force: { surface: "feed", modality: "video" } });
    const b = getOrAssign(db, "PID-B", { force: { surface: "feed", modality: "video" } });
    insertEvents(db, a.id, [
      { ts: 1000, type: "unit_impression", payload: { packId: "delta-demo" } },
      { ts: 2000, type: "unit_impression", payload: { packId: "delta-demo" } }, // a reload logs it again
      { ts: 30000, type: "task_complete", payload: { packId: "delta-demo" } },
    ]);
    insertEvents(db, b.id, [{ ts: 30000, type: "task_complete", payload: { packId: "delta-demo" } }]);
    const rows = buildExports(db).participantsCsv.trim().split("\n").slice(1).map((r) => r.split(","));
    expect(rows.map((r) => r[9])).toEqual(["1", "0"]);
  });

  it("produces events csv with one row per event", () => {
    const { eventsCsv } = buildExports(seed());
    const lines = eventsCsv.trim().split("\n");
    expect(lines[0]).toBe("event_id,participant_id,prolific_pid,ts_client,ts_server,type,payload_json");
    expect(lines).toHaveLength(7); // header + 6 events
    expect(lines[1]).toContain("unit_impression");
  });

  it("escapes payload json for csv", () => {
    const { eventsCsv } = buildExports(seed());
    const surveyLine = eventsCsv.split("\n").find((l) => l.includes("survey_submit"))!;
    // payload contains commas and quotes, so the field must be quoted
    expect(surveyLine).toMatch(/"\{""name"":""post""/);
  });
});
