import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS participants (
  id INTEGER PRIMARY KEY,
  prolific_pid TEXT UNIQUE NOT NULL,
  study_id TEXT,
  session_id TEXT,
  surface TEXT NOT NULL,
  modality TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  participant_id INTEGER NOT NULL REFERENCES participants(id),
  ts_client INTEGER,
  ts_server INTEGER NOT NULL,
  type TEXT NOT NULL,
  payload_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_participant ON events(participant_id);
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  surface TEXT NOT NULL,
  modality TEXT NOT NULL,
  page TEXT,
  topic TEXT,
  text TEXT NOT NULL
);
`;

export type Db = Database.Database;

export function createDb(dbPath: string = process.env.DB_PATH ?? "data/study.db"): Db {
  if (dbPath !== ":memory:") {
    mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  }
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.exec(SCHEMA);
  return db;
}

let singleton: Db | undefined;

export function getDb(): Db {
  if (!singleton) singleton = createDb();
  return singleton;
}
