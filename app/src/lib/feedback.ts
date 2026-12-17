// Notes left by testers from the test-mode banner. The only thing a test run
// ever writes: the study tables (participants, events) stay untouched, and
// these rows are outside the counts and the CSV exports.
import { z } from "zod";
import type { Db } from "./db";
import type { Condition } from "./conditions";

export const FeedbackSchema = z.object({
  text: z.string().trim().min(1).max(5000),
  // the screen the tester was on, e.g. "/task/2?step=rate", and the topic on task screens
  page: z.string().max(200).optional(),
  topic: z.string().max(100).optional(),
});

export type FeedbackInput = z.infer<typeof FeedbackSchema>;

export type FeedbackRow = {
  id: number;
  created_at: string;
  surface: string;
  modality: string;
  page: string | null;
  topic: string | null;
  text: string;
};

// The condition comes from the server-side cookie, never from the client.
export function insertFeedback(db: Db, condition: Condition, input: FeedbackInput): number {
  const result = db
    .prepare("INSERT INTO feedback (surface, modality, page, topic, text) VALUES (?, ?, ?, ?, ?)")
    .run(condition.surface, condition.modality, input.page ?? null, input.topic ?? null, input.text);
  return Number(result.lastInsertRowid);
}

export function listFeedback(db: Db): FeedbackRow[] {
  return db.prepare("SELECT * FROM feedback ORDER BY id DESC").all() as FeedbackRow[];
}

export function deleteFeedback(db: Db, id: number): boolean {
  return db.prepare("DELETE FROM feedback WHERE id = ?").run(id).changes > 0;
}
