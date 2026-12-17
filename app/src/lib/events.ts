import { z } from "zod";
import type { Db } from "./db";

export const EventBatchSchema = z.object({
  events: z
    .array(
      z.object({
        ts: z.number(),
        type: z.string().min(1).max(64),
        payload: z.record(z.string(), z.unknown()).optional(),
      })
    )
    .min(1)
    .max(500),
});

export type EventBatch = z.infer<typeof EventBatchSchema>;

export function insertEvents(db: Db, participantId: number, events: EventBatch["events"]): number {
  const exists = db.prepare("SELECT 1 FROM participants WHERE id = ?").get(participantId);
  if (!exists) throw new Error(`unknown participant ${participantId}`);
  const stmt = db.prepare(
    "INSERT INTO events (participant_id, ts_client, ts_server, type, payload_json) VALUES (?, ?, ?, ?, ?)"
  );
  const now = Date.now();
  const insertAll = db.transaction(() => {
    for (const e of events) {
      stmt.run(participantId, e.ts, now, e.type, e.payload ? JSON.stringify(e.payload) : null);
    }
  });
  insertAll();
  return events.length;
}
