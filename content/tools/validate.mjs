#!/usr/bin/env node
// Validates every pack against the shared schema and checks media files exist.
// Runs on Node >= 23.6 (native TypeScript type stripping for schema.ts import).
//
// Enforces the claim-first invariant: every pack must carry claim.source
// (written by hydrate-packs.mjs --create/--apply) and claim.text must match
// claim.source.claimText (claimMatchesSource). A canonicalScript starting
// with "[PLACEHOLDER]" is a known draft: it skips the word-count check and
// prints as DRAFT instead of OK, but still fails on any other problem.
//
// For the feed surface, pack.feed must hold exactly one unit item, unique ids,
// and every post image on disk. Every post image is feed/<id>.jpg for a post
// in the filler pool, and no pool post appears in two packs. The pool must
// parse and every pool photo must exist in private/feed/media/. SERP result
// ids must be unique too.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { feedDir, packsDir } from "./lib/paths.mjs";
import { PackSchema } from "../schema.ts";
import { claimMatchesSource } from "./lib/claims.mjs";
import { parseFillerPool } from "./lib/feed.mjs";

let failed = false;

// The filler pool, checked once. Its problems are reported after the packs.
const poolErrors = [];
let poolIds = null;
try {
  const pool = parseFillerPool(JSON.parse(readFileSync(path.join(feedDir, "filler.json"), "utf8")));
  poolIds = new Set(pool.map((p) => p.id));
  for (const p of pool) {
    if (!existsSync(path.join(feedDir, "media", `${p.id}.jpg`))) poolErrors.push(`missing pool photo: private/feed/media/${p.id}.jpg`);
  }
} catch (e) {
  poolErrors.push(e.message);
}
// feed image -> the packs that use it
const feedUse = new Map();

for (const id of readdirSync(packsDir)) {
  const dir = path.join(packsDir, id);
  const errors = [];
  let pack;
  try {
    pack = JSON.parse(readFileSync(path.join(dir, "pack.json"), "utf8"));
  } catch (e) {
    errors.push(`unreadable pack.json: ${e.message}`);
  }
  let isDraft = false;
  if (pack) {
    const parsed = PackSchema.safeParse(pack);
    if (!parsed.success) {
      errors.push(...parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
    } else {
      if (pack.id !== id) errors.push(`pack.id "${pack.id}" != directory name "${id}"`);

      if (!pack.claim.source) {
        errors.push(
          "claim.source missing: packs must be created from a claimreview-data record (hydrate-packs.mjs --create)"
        );
      } else if (!claimMatchesSource(pack)) {
        errors.push(
          `claim.text does not match claim.source.claimText:\n` +
            `      claim.text:              "${pack.claim.text}"\n` +
            `      claim.source.claimText:  "${pack.claim.source.claimText}"`
        );
      }

      isDraft = pack.canonicalScript.trim().startsWith("[PLACEHOLDER]");
      if (!isDraft) {
        const words = pack.canonicalScript.trim().split(/\s+/).length;
        if (words < 80 || words > 180) errors.push(`canonicalScript is ${words} words (want 80-180)`);
      }
      const feedIds = pack.feed.map((i) => i.id);
      if (new Set(feedIds).size !== feedIds.length) errors.push("feed item ids are not unique");
      const units = pack.feed.filter((i) => i.kind === "unit").length;
      if (units !== 1) errors.push(`feed has ${units} unit items (want exactly 1)`);
      for (const item of pack.feed.filter((i) => i.kind === "post")) {
        const m = /^feed\/([^/]+)\.jpg$/.exec(item.image);
        if (!m || (poolIds && !poolIds.has(m[1]))) errors.push(`feed post ${item.id} image ${item.image} is not feed/<id>.jpg for a pool post`);
        if (!feedUse.has(item.image)) feedUse.set(item.image, []);
        feedUse.get(item.image).push(id);
      }
      const serpIds = pack.serp.map((r) => r.id);
      if (new Set(serpIds).size !== serpIds.length) errors.push("serp result ids are not unique");
      const variants = Object.values(pack.renditions.video.variants ?? {});
      const media = [
        pack.renditions.video.src,
        pack.renditions.video.poster,
        pack.renditions.infographic.src,
        ...pack.renditions.carousel.cards,
        ...pack.feed.filter((i) => i.kind === "post").map((i) => i.image),
        ...variants.flatMap((v) => [v.src, v.poster, ...(v.captionsVtt ? [v.captionsVtt] : [])]),
      ];
      for (const rel of media) {
        if (!existsSync(path.join(dir, rel))) errors.push(`missing media file: ${rel}`);
      }
    }
  }
  if (errors.length) {
    failed = true;
    console.error(`FAIL ${id}\n  - ${errors.join("\n  - ")}`);
  } else if (isDraft) {
    console.log(`DRAFT ${id} (placeholder script)`);
  } else {
    console.log(`OK   ${id}`);
  }
}

const crossErrors = [...poolErrors];
for (const [image, ids] of feedUse) {
  if (ids.length > 1) crossErrors.push(`${image} is used by more than one feed slot: ${ids.join(", ")}`);
}
if (crossErrors.length) {
  failed = true;
  console.error(`FAIL feed filler\n  - ${crossErrors.join("\n  - ")}`);
} else {
  console.log("OK   feed filler (pool parses, photos on disk, no post in two feeds)");
}

process.exit(failed ? 1 : 0);
