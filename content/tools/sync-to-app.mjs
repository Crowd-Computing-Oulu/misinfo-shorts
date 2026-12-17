#!/usr/bin/env node
// Copies the active content set (see lib/paths.mjs) to where the app and the
// extension read it. Packs go to app/public/packs and extension/packs, with
// packs the source no longer has removed, and the topic order and the survey go
// to app/.study. npm runs this before dev, build, test and e2e. The extension
// copy leaves out each pack's feed/ folder, since it never shows the feed.
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { packsDir, rootDir, setDir } from "./lib/paths.mjs";
import { syncPacks, topicOrder } from "./lib/sync.mjs";

const ext = path.join(rootDir, "extension", "packs");
const targets = [path.join(rootDir, "app", "public", "packs"), ext];
const ids = syncPacks(packsDir, targets, { indexIn: ext, withoutFeed: [ext] });

const study = path.join(rootDir, "app", ".study");
mkdirSync(study, { recursive: true });
writeFileSync(path.join(study, "topics.json"), JSON.stringify(topicOrder(setDir, ids), null, 2) + "\n");
copyFileSync(path.join(setDir, "survey.json"), path.join(study, "survey.json"));

console.log(`synced ${ids.length} packs from ${path.relative(rootDir, setDir)}/`);
