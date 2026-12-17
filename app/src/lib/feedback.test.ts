import { describe, it, expect } from "vitest";
import { createDb } from "./db";
import { FeedbackSchema, insertFeedback, listFeedback, deleteFeedback } from "./feedback";

const cell = { surface: "serp", modality: "video" } as const;

describe("FeedbackSchema", () => {
  it("trims the text and refuses an empty note", () => {
    expect(FeedbackSchema.safeParse({ text: "  looks off  " }).data?.text).toBe("looks off");
    expect(FeedbackSchema.safeParse({ text: "   " }).success).toBe(false);
    expect(FeedbackSchema.safeParse({}).success).toBe(false);
  });
  it("caps the note length and keeps page and topic optional", () => {
    expect(FeedbackSchema.safeParse({ text: "x".repeat(5001) }).success).toBe(false);
    expect(FeedbackSchema.safeParse({ text: "ok", page: "/task/2?step=rate", topic: "delta-demo" }).success).toBe(
      true
    );
  });
});

describe("feedback storage", () => {
  it("stores a note with its condition and lists newest first", () => {
    const db = createDb(":memory:");
    const first = insertFeedback(db, cell, { text: "video autoplays muted", page: "/task/0", topic: "alpha-demo" });
    const second = insertFeedback(db, { surface: "chat", modality: "text" }, { text: "typo in answer" });
    expect(second).toBeGreaterThan(first);

    const rows = listFeedback(db);
    expect(rows.map((r) => r.id)).toEqual([second, first]);
    expect(rows[1]).toMatchObject({
      surface: "serp",
      modality: "video",
      page: "/task/0",
      topic: "alpha-demo",
      text: "video autoplays muted",
    });
    expect(rows[0].page).toBeNull();
    expect(rows[0].topic).toBeNull();
    expect(rows[0].created_at).toMatch(/^\d{4}-\d{2}-\d{2} /);
  });

  it("deletes one note and reports whether it existed", () => {
    const db = createDb(":memory:");
    const a = insertFeedback(db, cell, { text: "a" });
    const b = insertFeedback(db, cell, { text: "b" });
    expect(deleteFeedback(db, a)).toBe(true);
    expect(deleteFeedback(db, a)).toBe(false);
    expect(listFeedback(db).map((r) => r.id)).toEqual([b]);
  });

  it("never touches the study tables", () => {
    const db = createDb(":memory:");
    insertFeedback(db, cell, { text: "note" });
    expect((db.prepare("SELECT COUNT(*) AS n FROM participants").get() as { n: number }).n).toBe(0);
    expect((db.prepare("SELECT COUNT(*) AS n FROM events").get() as { n: number }).n).toBe(0);
  });
});
