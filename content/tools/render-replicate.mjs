#!/usr/bin/env node
// Renders talking-head fact-check videos via Replicate (TTS + OmniHuman) and
// replaces the placeholder media. Needs REPLICATE_API_TOKEN (env or app/.env.local)
// and a presenter image (generate one with --gen-presenter).
//
// OmniHuman quality degrades past ~15 s of audio, so the script is split into
// sentence chunks, each chunk is rendered separately, and the chunks are
// concatenated — which reproduces the jump-cut rhythm of real short-form video.
//
// Usage:
//   node content/tools/render-replicate.mjs --gen-presenter        # create content/presenter.png
//   node content/tools/render-replicate.mjs --dry-run              # show chunking, no API calls
//   node content/tools/render-replicate.mjs --pack <id>   # render one pack
//   node content/tools/render-replicate.mjs                        # render all packs
//   (--force re-renders packs that already have a Replicate video)
//
// After rendering: npm run validate:packs && npm run sync:packs
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { packsDir, setDir } from "./lib/paths.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const contentDir = path.join(here, "..");
const rootDir = path.join(contentDir, "..");
const config = JSON.parse(readFileSync(path.join(contentDir, "replicate.json"), "utf8"));

const args = process.argv.slice(2);
const has = (n) => args.includes(`--${n}`);
const flag = (n) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};

function token() {
  if (process.env.REPLICATE_API_TOKEN) return process.env.REPLICATE_API_TOKEN;
  const envFile = path.join(rootDir, "app", ".env.local");
  if (existsSync(envFile)) {
    const m = readFileSync(envFile, "utf8").match(/^REPLICATE_API_TOKEN=(.+)$/m);
    if (m) return m[1].trim();
  }
  console.error("REPLICATE_API_TOKEN not found (env or app/.env.local).");
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Create a prediction and poll until it resolves; returns the prediction object.
// Retries politely on 429 (low-credit accounts are throttled to 1-request bursts).
async function predict(model, input, label) {
  let res;
  for (let attempt = 0; ; attempt++) {
    res = await fetch(`https://api.replicate.com/v1/models/${model}/predictions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json", Prefer: "wait=30" },
      body: JSON.stringify({ input }),
    });
    if (res.status !== 429) break;
    if (attempt >= 10) throw new Error(`${model} -> still throttled after ${attempt} retries (check credit balance)`);
    const body = await res.json().catch(() => ({}));
    const wait = (body.retry_after ?? 15) + 5;
    console.log(`  ${label}: throttled (429), retrying in ${wait}s...`);
    await sleep(wait * 1000);
  }
  if (!res.ok) throw new Error(`${model} -> HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  let pred = await res.json();
  while (!["succeeded", "failed", "canceled"].includes(pred.status)) {
    await sleep(5000);
    const poll = await fetch(`https://api.replicate.com/v1/predictions/${pred.id}`, {
      headers: { Authorization: `Bearer ${token()}` },
    });
    pred = await poll.json();
    process.stdout.write(`  ${label}: ${pred.status}      \r`);
  }
  if (pred.status !== "succeeded") throw new Error(`${label} ${pred.status}: ${String(pred.error).slice(0, 300)}`);
  return pred;
}

const outputUrl = (pred) => (Array.isArray(pred.output) ? pred.output[0] : pred.output);

function download(url, dest) {
  execFileSync("curl", ["-fsSL", "--retry", "3", "-o", dest, url], { stdio: "inherit" });
}

function probeDuration(file) {
  const out = execFileSync("ffprobe", [
    "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", file,
  ]).toString();
  return parseFloat(out);
}

function dataUri(file) {
  const ext = path.extname(file).slice(1) || "png";
  return `data:image/${ext};base64,${readFileSync(file).toString("base64")}`;
}

// Split into sentences, then group into chunks of <= maxWordsPerChunk words.
export function chunkScript(script, maxWords) {
  // Split only where a terminator is followed by whitespace or end of text, so
  // domain-like tokens ("FactCheck.org") stay inside their sentence.
  const sentences = script
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const chunks = [];
  let current = [];
  let words = 0;
  for (const s of sentences) {
    const w = s.split(/\s+/).length;
    if (current.length && words + w > maxWords) {
      chunks.push(current);
      current = [];
      words = 0;
    }
    current.push(s);
    words += w;
  }
  if (current.length) chunks.push(current);
  return chunks; // array of sentence-arrays
}

function vttTime(t) {
  const h = String(Math.floor(t / 3600)).padStart(2, "0");
  const m = String(Math.floor((t % 3600) / 60)).padStart(2, "0");
  const s = (t % 60).toFixed(3).padStart(6, "0");
  return `${h}:${m}:${s}`;
}

// Proportional per-sentence cue timing within each measured chunk duration.
function buildVtt(chunks, chunkDurations) {
  let t = 0;
  const cues = [];
  chunks.forEach((sentences, i) => {
    const totalWords = sentences.reduce((n, s) => n + s.split(/\s+/).length, 0);
    let offset = t;
    for (const s of sentences) {
      const frac = s.split(/\s+/).length / totalWords;
      const dur = chunkDurations[i] * frac;
      cues.push(`${vttTime(offset)} --> ${vttTime(offset + dur)}\n${s}`);
      offset += dur;
    }
    t += chunkDurations[i];
  });
  return `WEBVTT\n\n${cues.join("\n\n")}\n`;
}

if (has("gen-presenter")) {
  const pred = await predict(
    config.imageModel,
    { prompt: config.presenterPrompt, aspect_ratio: "9:16", output_format: "png" },
    "presenter"
  );
  download(outputUrl(pred), path.join(setDir, config.presenterImage));
  console.log(`\npresenter image saved to content/${config.presenterImage}`);
  process.exit(0);
}

const dryRun = has("dry-run");
const onlyPack = flag("pack");
const force = has("force");
const presenterPath = path.join(setDir, config.presenterImage);
if (!dryRun && !existsSync(presenterPath)) {
  console.error(`content/${config.presenterImage} missing — run with --gen-presenter first`);
  process.exit(1);
}

async function renderPack(id) {
  const dir = path.join(packsDir, id);
  const pack = JSON.parse(readFileSync(path.join(dir, "pack.json"), "utf8"));
  if (pack.renditions.video.variants?.replicate && !force) {
    console.log(`skip ${id} (replicate variant exists; --force to re-render)`);
    return;
  }
  const chunks = chunkScript(pack.canonicalScript, config.maxWordsPerChunk);
  console.log(`── ${id}: ${chunks.length} chunks (${chunks.map((c) => c.join(" ").split(/\s+/).length + "w").join(", ")})`);
  if (dryRun) {
    chunks.forEach((c, i) => console.log(`   [${i}] ${c.join(" ").slice(0, 90)}...`));
    return;
  }

  const work = path.join(contentDir, ".cache", "render", id);
  mkdirSync(work, { recursive: true });
  const predictionIds = [];
  const chunkFiles = [];
  const chunkDurations = [];

  for (let i = 0; i < chunks.length; i++) {
    const videoFile = path.join(work, `chunk-${i}.mp4`);
    const audioFile = path.join(work, `chunk-${i}.mp3`);

    // resume: chunks already rendered in a previous (possibly failed) run are reused
    if (existsSync(videoFile)) {
      chunkFiles.push(videoFile);
      chunkDurations.push(probeDuration(videoFile));
      console.log(`  ${id} chunk ${i + 1}/${chunks.length} cached (${chunkDurations[i].toFixed(1)}s)`);
      continue;
    }

    let audioUri;
    if (existsSync(audioFile)) {
      audioUri = `data:audio/mpeg;base64,${readFileSync(audioFile).toString("base64")}`;
      console.log(`  ${id} tts ${i + 1}/${chunks.length} cached`);
    } else {
      const text = chunks[i].join(" ");
      const tts = await predict(
        config.ttsModel,
        { text, voice_id: config.ttsVoice, audio_format: "mp3", english_normalization: true },
        `${id} tts ${i + 1}/${chunks.length}`
      );
      predictionIds.push(tts.id);
      audioUri = outputUrl(tts);
      download(audioUri, audioFile);
    }

    const avatar = await predict(
      config.avatarModel,
      { image: dataUri(presenterPath), audio: audioUri },
      `${id} avatar ${i + 1}/${chunks.length}`
    );
    predictionIds.push(avatar.id);
    download(outputUrl(avatar), videoFile);
    chunkFiles.push(videoFile);
    chunkDurations.push(probeDuration(videoFile));
    console.log(`\n  ${id} chunk ${i + 1}/${chunks.length} done (${chunkDurations[i].toFixed(1)}s)`);
  }

  // concatenate chunks (re-encode for safe timestamps across generations)
  const listFile = path.join(work, "concat.txt");
  writeFileSync(listFile, chunkFiles.map((f) => `file '${f}'`).join("\n") + "\n");
  execFileSync(
    "ffmpeg",
    ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listFile,
     "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac",
     path.join(dir, "video-replicate.mp4")],
    { stdio: "inherit" }
  );
  execFileSync(
    "ffmpeg",
    ["-y", "-loglevel", "error", "-ss", "0.5", "-i", path.join(dir, "video-replicate.mp4"), "-frames:v", "1", path.join(dir, "poster-replicate.jpg")],
    { stdio: "inherit" }
  );
  writeFileSync(path.join(dir, "captions-replicate.vtt"), buildVtt(chunks, chunkDurations));

  pack.renditions.video.variants = {
    ...pack.renditions.video.variants,
    replicate: {
      src: "video-replicate.mp4",
      poster: "poster-replicate.jpg",
      durationS: Math.round(chunkDurations.reduce((a, b) => a + b, 0)),
      captionsVtt: "captions-replicate.vtt",
      predictions: predictionIds,
      renderedAt: new Date().toISOString(),
    },
  };
  writeFileSync(path.join(dir, "pack.json"), JSON.stringify(pack, null, 2) + "\n");
  console.log(`  ${id}: replicate variant written (${pack.renditions.video.variants.replicate.durationS}s)`);
}

const ids = readdirSync(packsDir).filter((id) => !onlyPack || id === onlyPack);
for (const id of ids) {
  await renderPack(id);
}
if (!dryRun) console.log("\nDone. Run: npm run validate:packs && npm run sync:packs");
