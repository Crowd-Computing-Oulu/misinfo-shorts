#!/usr/bin/env node
// Renders real avatar videos for the packs via the HeyGen API (v3) and replaces
// the placeholder media. Needs HEYGEN_API_KEY (env, or app/.env.local) and
// content/heygen.json filled in (avatar + voice ids).
//
// Usage:
//   node content/tools/render-heygen.mjs --list-avatars     # pick an avatar id
//   node content/tools/render-heygen.mjs --list-voices      # pick a voice id
//   node content/tools/render-heygen.mjs --dry-run          # show payloads, no API calls
//   node content/tools/render-heygen.mjs                    # render all packs lacking real video
//   node content/tools/render-heygen.mjs --pack <id> --force
//
// After rendering: npm run validate:packs && npm run sync:packs
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { packsDir } from "./lib/paths.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const contentDir = path.join(here, "..");
const rootDir = path.join(contentDir, "..");

const API = "https://api.heygen.com";
const POLL_INTERVAL_MS = 15_000;
const POLL_TIMEOUT_MS = 20 * 60_000;

const args = process.argv.slice(2);
const has = (n) => args.includes(`--${n}`);
const flag = (n) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};

function apiKey() {
  if (process.env.HEYGEN_API_KEY) return process.env.HEYGEN_API_KEY;
  const envFile = path.join(rootDir, "app", ".env.local");
  if (existsSync(envFile)) {
    const m = readFileSync(envFile, "utf8").match(/^HEYGEN_API_KEY=(.+)$/m);
    if (m) return m[1].trim();
  }
  console.error("HEYGEN_API_KEY not found. Add it to app/.env.local (see README, 'Real video rendering').");
  process.exit(1);
}

async function call(method, pathname, body) {
  const res = await fetch(`${API}${pathname}`, {
    method,
    headers: { "x-api-key": apiKey(), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${pathname} -> HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

if (has("list-avatars")) {
  const data = await call("GET", "/v3/avatars/looks?ownership=public");
  console.log(JSON.stringify(data, null, 2).slice(0, 8000));
  process.exit(0);
}
if (has("list-voices")) {
  const data = await call("GET", "/v3/voices");
  console.log(JSON.stringify(data, null, 2).slice(0, 8000));
  process.exit(0);
}

const config = JSON.parse(readFileSync(path.join(contentDir, "heygen.json"), "utf8"));
const dryRun = has("dry-run");
if (!dryRun && (config.avatarId.startsWith("SET_ME") || config.voiceId.startsWith("SET_ME"))) {
  console.error("Fill in avatarId and voiceId in content/heygen.json first (use --list-avatars / --list-voices).");
  process.exit(1);
}

const onlyPack = flag("pack");
const force = has("force");
const ids = readdirSync(packsDir).filter((id) => !onlyPack || id === onlyPack);

function payloadFor(pack) {
  return {
    type: "avatar",
    avatar_id: config.avatarId,
    voice_id: config.voiceId,
    script: pack.canonicalScript,
    title: `misinfo-shorts ${pack.id}`,
    resolution: config.resolution,
    aspect_ratio: config.aspectRatio,
    engine: { type: config.engine },
    caption: { file_format: "srt", style: "default" },
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function renderPack(id) {
  const dir = path.join(packsDir, id);
  const pack = JSON.parse(readFileSync(path.join(dir, "pack.json"), "utf8"));
  if (pack.renditions.video.variants?.heygen && !force) {
    console.log(`skip ${id} (heygen variant exists; use --force to re-render)`);
    return;
  }

  const payload = payloadFor(pack);
  if (dryRun) {
    console.log(`── ${id} payload:\n${JSON.stringify(payload, null, 2)}\n`);
    return;
  }

  console.log(`render ${id}: submitting...`);
  const created = await call("POST", "/v3/videos", payload);
  const videoId = created.video_id ?? created.data?.video_id;
  if (!videoId) throw new Error(`no video_id in response: ${JSON.stringify(created).slice(0, 300)}`);

  const started = Date.now();
  let status;
  for (;;) {
    if (Date.now() - started > POLL_TIMEOUT_MS) throw new Error(`timeout waiting for ${id} (${videoId})`);
    status = await call("GET", `/v3/videos/${videoId}`);
    const s = status.status ?? status.data?.status;
    process.stdout.write(`  ${id}: ${s}      \r`);
    if (s === "completed") break;
    if (s === "failed") throw new Error(`render failed for ${id}: ${status.failure_message ?? "unknown"}`);
    await sleep(POLL_INTERVAL_MS);
  }
  const d = status.data ?? status;
  const url = d.captioned_video_url ?? d.video_url; // prefer burned-in captions
  if (!url) throw new Error(`no download url for ${id}`);
  execFileSync("curl", ["-fsSL", "--retry", "3", "-o", path.join(dir, "video-heygen.mp4"), url], { stdio: "inherit" });

  // poster from the rendered video (frame at 1 s); keep the SVG if ffmpeg is unavailable
  let poster = pack.renditions.video.poster;
  try {
    execFileSync(
      "ffmpeg",
      ["-y", "-loglevel", "error", "-ss", "1", "-i", path.join(dir, "video-heygen.mp4"), "-frames:v", "1", path.join(dir, "poster-heygen.jpg")],
      { stdio: "inherit" }
    );
    poster = "poster-heygen.jpg";
  } catch {
    console.warn(`  ${id}: ffmpeg unavailable, keeping ${poster}`);
  }

  pack.renditions.video.variants = {
    ...pack.renditions.video.variants,
    heygen: {
      src: "video-heygen.mp4",
      poster,
      durationS: Math.round(d.duration ?? pack.renditions.video.durationS),
      heygenVideoId: videoId,
      renderedAt: new Date().toISOString(),
    },
  };
  writeFileSync(path.join(dir, "pack.json"), JSON.stringify(pack, null, 2) + "\n");
  console.log(`\n  ${id}: heygen variant written (${pack.renditions.video.variants.heygen.durationS}s)`);
}

for (const id of ids) {
  await renderPack(id);
}
if (!dryRun) console.log("\nAll done. Run: npm run validate:packs && npm run sync:packs");
