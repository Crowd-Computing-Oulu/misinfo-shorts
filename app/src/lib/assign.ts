import type { Db } from "./db";
import { CELLS, type Condition, type Modality, type Surface } from "./conditions";

export type ParticipantRow = {
  id: number;
  prolific_pid: string;
  study_id: string | null;
  session_id: string | null;
  surface: Surface;
  modality: Modality;
  created_at: string;
  completed_at: string | null;
};

export type AssignOptions = {
  studyId?: string;
  sessionId?: string;
  force?: Condition; // test/dev only, wired behind an env check at the API layer
};

export function getOrAssign(db: Db, prolificPid: string, opts: AssignOptions = {}): ParticipantRow {
  const assign = db.transaction((): ParticipantRow => {
    const existing = db
      .prepare("SELECT * FROM participants WHERE prolific_pid = ?")
      .get(prolificPid) as ParticipantRow | undefined;
    if (existing) return existing;

    let cell: Condition;
    if (opts.force) {
      cell = opts.force;
    } else {
      const counts = db
        .prepare("SELECT surface, modality, COUNT(*) AS c FROM participants GROUP BY surface, modality")
        .all() as { surface: Surface; modality: Modality; c: number }[];
      const countOf = (c: Condition) =>
        counts.find((r) => r.surface === c.surface && r.modality === c.modality)?.c ?? 0;
      cell = CELLS.reduce((min, c) => (countOf(c) < countOf(min) ? c : min), CELLS[0]);
    }

    const info = db
      .prepare(
        "INSERT INTO participants (prolific_pid, study_id, session_id, surface, modality) VALUES (?, ?, ?, ?, ?)"
      )
      .run(prolificPid, opts.studyId ?? null, opts.sessionId ?? null, cell.surface, cell.modality);
    return db.prepare("SELECT * FROM participants WHERE id = ?").get(info.lastInsertRowid) as ParticipantRow;
  });
  return assign();
}
