#!/usr/bin/env node
// Builds the filler pool from the selection. Reads private/feed/selection.json,
// $BERD_DIR/candidates.json and private/feed/handles.json, then writes
// private/feed/filler.json and the photos private/feed/media/f01.jpg to f60.jpg.
//
// Usage:
//   node content/tools/build-filler.mjs [--force] [--berd-dir D]
//   (--out-dir D writes filler.json and media/ to D in place of private/feed,
//    --selection F and --handles F read other files, both for tests)
//
// Stops before writing anything when the selection has a problem, when a
// handle equals a real username in $BERD_DIR/influencers.txt, or when a photo
// fails. Photos are converted into a temporary folder first, and only when
// all of them are done does the tool replace media/ and write filler.json.
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, mkdtempSync, rmSync, renameSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { feedDir } from "./lib/paths.mjs";
import { POOL_QUOTA, berdDirFrom, checkSelection, cropBox, buildPool } from "./lib/filler.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const contentDir = path.join(here, "..");
const rootDir = path.join(contentDir, "..");

const args = process.argv.slice(2);
const flag = (n) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const berdDir = berdDirFrom(args, process.env, rootDir, path.resolve);
const outDir = path.resolve(flag("out-dir") ?? feedDir);
const selectionPath = path.resolve(flag("selection") ?? path.join(feedDir, "selection.json"));
const handlesPath = path.resolve(flag("handles") ?? path.join(feedDir, "handles.json"));
const force = args.includes("--force");

function stop(message) {
  console.error(message);
  process.exit(1);
}

const readJson = (file, what) => {
  if (!existsSync(file)) stop(`${what} not found at ${file}`);
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    stop(`${what} at ${file} does not parse: ${e.message}`);
  }
};

const poolPath = path.join(outDir, "filler.json");
if (existsSync(poolPath) && !force) stop(`${poolPath} exists. Rerun with --force to overwrite it.`);

const selection = readJson(selectionPath, "selection.json");
const { candidates } = readJson(path.join(berdDir, "candidates.json"), "candidates.json");
const handles = readJson(handlesPath, "handles.json");

// 1. The selection matches the candidates and the quota.
const check = checkSelection(selection.keep ?? [], candidates);
if (!check.ok) {
  const table = Object.entries(POOL_QUOTA)
    .map(([c, q]) => `  ${c.padEnd(10)} ${String(check.perCategory[c] ?? 0).padStart(3)} / ${q}`)
    .join("\n");
  stop(`The selection has problems, nothing was written.\n  ${check.problems.join("\n  ")}\nKept per category:\n${table}`);
}

// 2. No invented handle is a real account in the dataset.
const influencersPath = path.join(berdDir, "influencers.txt");
if (!existsSync(influencersPath)) stop(`influencers.txt not found at ${influencersPath}`);
const realNames = new Set(
  readFileSync(influencersPath, "utf8")
    .split("\n")
    .slice(2)
    .map((l) => l.split("\t")[0].trim().toLowerCase())
    .filter(Boolean),
);
const clashes = Object.values(handles).flat().filter((h) => realNames.has(h.author.toLowerCase()));
if (clashes.length) stop(`handles.json has real usernames, replace them: ${clashes.map((h) => h.author).join(", ")}`);

// 3. Every kept post has its sharpened photo on disk.
const byId = new Map(candidates.map((c) => [c.postId, c]));
const kept = selection.keep.map((id) => byId.get(id));
for (const c of kept) {
  if (!existsSync(path.join(berdDir, c.upscaled))) stop(`Post ${c.postId} (${c.category}) has no sharpened photo at ${c.upscaled}, nothing was written.`);
}

function sizeOf(file) {
  const out = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", file], {
    encoding: "utf8",
  });
  const [width, height] = out.trim().split("x").map(Number);
  if (!width || !height) throw new Error(`ffprobe read no size from ${file}`);
  return { width, height };
}

// 4. Crop, scale and strip each photo into a temporary folder.
mkdirSync(outDir, { recursive: true });
const tmp = mkdtempSync(path.join(outDir, ".media-build-"));
const dims = {};
try {
  for (const c of kept) {
    const src = path.join(berdDir, c.upscaled);
    try {
      const { width, height } = sizeOf(src);
      const b = cropBox(width, height);
      const out = path.join(tmp, `${c.postId}.jpg`);
      execFileSync(
        "ffmpeg",
        ["-y", "-v", "error", "-i", src, "-vf", `crop=${b.w}:${b.h}:${b.x}:${b.y},scale=1080:-2`, "-map_metadata", "-1", "-q:v", "3", out],
        { stdio: ["ignore", "ignore", "pipe"] },
      );
      dims[c.postId] = sizeOf(out);
    } catch (e) {
      throw new Error(`Post ${c.postId} (${c.category}) failed to convert: ${String(e.stderr ?? e.message).trim()}`);
    }
  }
} catch (e) {
  rmSync(tmp, { recursive: true, force: true });
  stop(`${e.message}\nNothing was written.`);
}

// 5. Every photo is done. Replace media/ and write the pool.
const pool = buildPool(kept, handles, dims);
const mediaDir = path.join(outDir, "media");
mkdirSync(mediaDir, { recursive: true });
for (const f of readdirSync(mediaDir)) rmSync(path.join(mediaDir, f), { recursive: true, force: true });
for (const e of pool) renameSync(path.join(tmp, `${e.source.postId}.jpg`), path.join(mediaDir, `${e.id}.jpg`));
rmSync(tmp, { recursive: true, force: true });
writeFileSync(poolPath, JSON.stringify(pool, null, 2) + "\n");

const oneLine = (s) => s.replace(/\s+/g, " ").slice(0, 50);
console.log(`Wrote ${pool.length} posts to ${poolPath} and their photos to ${mediaDir}\n`);
for (const e of pool) {
  console.log(`${e.id}  ${e.category.padEnd(9)} ${e.author.padEnd(24)} ${String(e.width).padStart(4)}x${String(e.height).padEnd(5)} ${oneLine(e.caption)}`);
}
console.log("\nNext: node content/tools/build-feed.mjs --force, then npm run validate:packs && npm run sync:packs");
