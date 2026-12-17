#!/usr/bin/env node
// Exports the study database to CSV: data/export/participants.csv + events.csv.
// Usage: node app/scripts/export.mjs  (DB_PATH env overrides the database file)
// Runs on Node >= 23.6 (native TypeScript type stripping).
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createDb } from "../src/lib/db.ts";
import { buildExports } from "../src/lib/export.ts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const dbPath = process.env.DB_PATH ?? path.join(root, "data", "study.db");
const outDir = path.join(root, "data", "export");
mkdirSync(outDir, { recursive: true });

const db = createDb(dbPath);
const { participantsCsv, eventsCsv } = buildExports(db);
writeFileSync(path.join(outDir, "participants.csv"), participantsCsv);
writeFileSync(path.join(outDir, "events.csv"), eventsCsv);
console.log(`exported ${participantsCsv.trim().split("\n").length - 1} participants and ${eventsCsv.trim().split("\n").length - 1} events to ${outDir}`);
