#!/usr/bin/env node
// Writes pack.feed for every pack (or one) from the filler pool in
// private/feed/filler.json. Each feed gets eleven posts that no other pack's
// feed uses, in the fixed topic mix of lib/feed.mjs, with the unit item at the
// chosen rank. The posts' photos are copied into the pack's feed/ folder and
// any other file there is removed. Deterministic, no model, no network.
// Reordering posts afterwards is an edit to pack.json.
//
//   node content/tools/build-feed.mjs                       # every pack lacking a feed
//   node content/tools/build-feed.mjs --force               # rebuild all packs in id order, the full partition
//   node content/tools/build-feed.mjs --pack <id>           # one pack, if it lacks a feed
//   node content/tools/build-feed.mjs --pack <id> --force   # rebuild one pack from posts no other feed uses
//   node content/tools/build-feed.mjs --unit-at 6 --dry-run
//
// The old --posts flag is gone, since the mix fixes every feed at eleven posts.
//
// `buildFeedFor(packDir, pack, opts)` does one pack and returns the updated
// pack (used by hydrate-packs.mjs --create). The pool and its photos come from
// build-filler.mjs. A missing photo is an error, never a download.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { feedDir, packsDir } from "./lib/paths.mjs";
import { FEED_DEFAULTS, composeFeed, feedImagesOf, parseFillerPool, pickFiller, usedFillerIds } from "./lib/feed.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const contentDir = path.join(here, "..");

export function loadFillerPool() {
  return parseFillerPool(JSON.parse(readFileSync(path.join(feedDir, "filler.json"), "utf8")));
}

// Every pack.json under private/packs, in id order.
function readPacks() {
  return readdirSync(packsDir)
    .sort()
    .map((id) => path.join(packsDir, id, "pack.json"))
    .filter((p) => existsSync(p))
    .map((p) => JSON.parse(readFileSync(p, "utf8")));
}

// opts: { unitAt, pool, used, dryRun }. Without `used`, the posts in the other
// packs' feeds on disk count as used.
export function buildFeedFor(packDir, pack, opts = {}) {
  const unitAt = opts.unitAt ?? FEED_DEFAULTS.unitAt;
  const pool = opts.pool ?? loadFillerPool();
  const used = opts.used ?? usedFillerIds(readPacks(), pack.id);
  const chosen = pickFiller(pool, pack.id, used);
  const feed = composeFeed(chosen, { unitAt });
  // Every photo is checked up front, in dry run too, so a failed run never
  // leaves a half-filled feed/ folder behind.
  const photos = chosen.map((f) => path.join(feedDir, "media", `${f.id}.jpg`));
  for (const src of photos) {
    if (!existsSync(src)) throw new Error(`missing filler photo ${path.relative(contentDir, src)} (run build-filler.mjs)`);
  }
  if (!opts.dryRun) {
    const dest = path.join(packDir, "feed");
    mkdirSync(dest, { recursive: true });
    for (const src of photos) copyFileSync(src, path.join(dest, path.basename(src)));
    const keep = new Set(feedImagesOf(feed).map((rel) => path.basename(rel)));
    for (const name of readdirSync(dest)) {
      if (!keep.has(name)) rmSync(path.join(dest, name), { recursive: true, force: true });
    }
  }
  return { ...pack, feed };
}

function main() {
  const args = process.argv.slice(2);
  const has = (flag) => args.includes(`--${flag}`);
  const value = (flag) => {
    const i = args.indexOf(`--${flag}`);
    return i === -1 ? undefined : args[i + 1];
  };
  if (has("posts")) {
    console.error("--posts is gone, every feed holds the fixed mix of eleven posts");
    process.exit(1);
  }
  const only = value("pack");
  const force = has("force");
  const dryRun = has("dry-run");
  let unitAt;
  if (value("unit-at") !== undefined) {
    unitAt = Number(value("unit-at"));
    if (!Number.isInteger(unitAt) || unitAt < 1) {
      console.error(`--unit-at must be a positive integer, got "${value("unit-at")}"`);
      process.exit(1);
    }
  }
  const pool = loadFillerPool();
  const categoryOf = new Map(pool.map((p) => [`feed/${p.id}.jpg`, p.category]));

  // The current packs, kept up to date as feeds are built so each one counts
  // the posts the earlier ones took. A full --force run starts from empty
  // feeds, so the result is the full partition whatever was there before.
  const onDisk = readPacks();
  const before = new Map(onDisk.map((p) => [p.id, p]));
  const packs = new Map(onDisk.map((p) => [p.id, force && !only ? { ...p, feed: undefined } : p]));
  if (only && !packs.has(only)) {
    console.error(`no such pack: ${only}`);
    process.exit(1);
  }

  for (const id of only ? [only] : [...packs.keys()]) {
    const packDir = path.join(packsDir, id);
    const pack = before.get(id);
    if (pack.feed && !force) {
      console.log(`skip ${id} (feed exists, use --force to rebuild)`);
      continue;
    }
    try {
      const used = usedFillerIds([...packs.values()], id);
      const updated = buildFeedFor(packDir, pack, { unitAt, pool, used, dryRun });
      packs.set(id, updated);
      const rank = updated.feed.findIndex((i) => i.kind === "unit") + 1;
      if (dryRun) {
        console.log(`${id}: ${updated.feed.length} items, unit at rank ${rank}`);
        for (const [i, item] of updated.feed.entries()) {
          const line =
            item.kind === "unit"
              ? "UNIT"
              : `${item.id}  ${item.image.padEnd(13)} ${categoryOf.get(item.image).padEnd(9)} @${item.author}  ${item.caption}`;
          console.log(`  ${String(i + 1).padStart(2)}  ${line}`);
        }
        continue;
      }
      writeFileSync(path.join(packDir, "pack.json"), JSON.stringify(updated, null, 2) + "\n");
      console.log(`wrote ${id}: ${updated.feed.length} items, unit at rank ${rank}`);
    } catch (e) {
      console.error(`${id}: ${e.message}`);
      process.exit(1);
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
