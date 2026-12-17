import { timingSafeEqual, createHash } from "node:crypto";
import type { Db } from "./db";
import { CELLS, type Modality, type Surface } from "./conditions";

// Constant-time key check. Returns false whenever no key is configured, so the
// admin surface is disabled by default.
export function isValidAdminKey(
  provided: string | null | undefined,
  expected: string | undefined = process.env.ADMIN_KEY
): boolean {
  if (!expected || !provided) return false;
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export type CellStat = { surface: Surface; modality: Modality; count: number; completed: number };

export type AdminStats = {
  totalParticipants: number;
  completed: number;
  eventsCount: number;
  cells: CellStat[];
  recent: {
    id: number;
    prolific_pid: string;
    surface: string;
    modality: string;
    created_at: string;
    completed_at: string | null;
    events: number;
  }[];
};

export function buildStats(db: Db): AdminStats {
  const totals = db
    .prepare("SELECT COUNT(*) AS n, SUM(completed_at IS NOT NULL) AS done FROM participants")
    .get() as { n: number; done: number | null };
  const eventsCount = (db.prepare("SELECT COUNT(*) AS n FROM events").get() as { n: number }).n;

  const cellRows = db
    .prepare(
      "SELECT surface, modality, COUNT(*) AS count, SUM(completed_at IS NOT NULL) AS completed FROM participants GROUP BY surface, modality"
    )
    .all() as { surface: Surface; modality: Modality; count: number; completed: number | null }[];
  const cells: CellStat[] = CELLS.map((c) => {
    const row = cellRows.find((r) => r.surface === c.surface && r.modality === c.modality);
    return { ...c, count: row?.count ?? 0, completed: row?.completed ?? 0 };
  });

  const recent = db
    .prepare(
      `SELECT p.id, p.prolific_pid, p.surface, p.modality, p.created_at, p.completed_at,
              (SELECT COUNT(*) FROM events e WHERE e.participant_id = p.id) AS events
       FROM participants p ORDER BY p.id DESC LIMIT 20`
    )
    .all() as AdminStats["recent"];

  return {
    totalParticipants: totals.n,
    completed: totals.done ?? 0,
    eventsCount,
    cells,
    recent,
  };
}

export type ParticipantDetail = {
  participant: {
    id: number;
    prolific_pid: string;
    study_id: string | null;
    session_id: string | null;
    surface: string;
    modality: string;
    created_at: string;
    completed_at: string | null;
  };
  // one entry per survey_submit event, in submission order
  surveys: { name: string; answers: Record<string, string> }[];
  events: { id: number; ts_client: number | null; ts_server: number; type: string; payload: unknown }[];
};

// Everything the study holds about one participant, for the admin inspect page.
export function participantDetail(db: Db, id: number): ParticipantDetail | null {
  const participant = db.prepare("SELECT * FROM participants WHERE id = ?").get(id) as
    | ParticipantDetail["participant"]
    | undefined;
  if (!participant) return null;
  const rows = db
    .prepare("SELECT id, ts_client, ts_server, type, payload_json FROM events WHERE participant_id = ? ORDER BY id")
    .all(id) as { id: number; ts_client: number | null; ts_server: number; type: string; payload_json: string | null }[];
  const events = rows.map(({ payload_json, ...e }) => ({
    ...e,
    payload: payload_json ? (JSON.parse(payload_json) as unknown) : null,
  }));
  const surveys = events
    .filter((e) => e.type === "survey_submit")
    .map((e) => e.payload as { name?: string; answers?: Record<string, string> })
    .map((p) => ({ name: p.name ?? "?", answers: p.answers ?? {} }));
  return { participant, surveys, events };
}

// Removes a participant and every event they logged. Frees their Prolific pid,
// so the same person can be assigned again. Returns false when the id is unknown.
export function deleteParticipant(db: Db, id: number): boolean {
  const run = db.transaction(() => {
    db.prepare("DELETE FROM events WHERE participant_id = ?").run(id);
    return db.prepare("DELETE FROM participants WHERE id = ?").run(id).changes > 0;
  });
  return run();
}
