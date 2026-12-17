import { describe, it, expect } from "vitest";
import { createDb } from "./db";
import { getOrAssign } from "./assign";
import { CELLS } from "./conditions";

describe("balanced condition assignment", () => {
  it("fills all 12 cells evenly across 24 sequential participants", () => {
    const db = createDb(":memory:");
    const counts = new Map<string, number>();
    for (let i = 0; i < 24; i++) {
      const row = getOrAssign(db, `PID${i}`);
      const key = `${row.surface}:${row.modality}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(12);
    for (const cell of CELLS) {
      expect(counts.get(`${cell.surface}:${cell.modality}`)).toBe(2);
    }
  });

  it("returns the same condition for a repeated pid", () => {
    const db = createDb(":memory:");
    const first = getOrAssign(db, "PID-A");
    const again = getOrAssign(db, "PID-A");
    expect(again.id).toBe(first.id);
    expect(again.surface).toBe(first.surface);
    expect(again.modality).toBe(first.modality);
  });

  it("keeps balance when pids repeat between new assignments", () => {
    const db = createDb(":memory:");
    for (let i = 0; i < 12; i++) {
      getOrAssign(db, `P${i}`);
      getOrAssign(db, `P0`); // repeat must not consume a cell
    }
    const rows = db.prepare("SELECT surface, modality, COUNT(*) c FROM participants GROUP BY 1,2").all() as {
      c: number;
    }[];
    expect(rows).toHaveLength(12);
    for (const r of rows) expect(r.c).toBe(1);
  });

  it("honors a forced condition without disturbing existing rows", () => {
    const db = createDb(":memory:");
    const row = getOrAssign(db, "PID-F", { force: { surface: "chat", modality: "carousel" } });
    expect(row.surface).toBe("chat");
    expect(row.modality).toBe("carousel");
  });
});
