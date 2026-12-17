#!/usr/bin/env node
// Cheap video variant: the correction script read by one fixed ElevenLabs voice
// over the pack's poster card, with sentence captions burned in. No avatar, no
// paid API (ElevenLabs runs on the subscription quota through its logged-in
// CLI), a minute per pack. Meant as the proto/placeholder video until the
// avatar renders (render-replicate.mjs / render-heygen.mjs) exist; the app's
// "auto" video source prefers those and falls back to this one.
//
// Per pack it writes video-cheap.mp4 (720x1280, h264, faststart), poster-cheap.jpg,
// captions-cheap.vtt (kept as a transcript, the app does not load it, since the
// captions are burned in), and a renditions.video.variants.cheap block with the
// duration, voice, model and render time. Speech and alignment are cached under
// content/.cache/render-cheap/<id>/ keyed by the script text, so re-running
// after a card redesign does not re-spend quota.
//
// Usage:
//   node content/tools/render-cheap.mjs --dry-run [--pack <id>]   # show sentences and char counts, no calls
//   node content/tools/render-cheap.mjs --pack <id>
//   node content/tools/render-cheap.mjs                            # every pack lacking a cheap variant
//   node content/tools/render-cheap.mjs --pack <id> --force        # re-render even if the variant exists
//
// Needs: ffmpeg on PATH, the `elevenlabs` CLI logged in, playwright (root devDependency).
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { packsDir } from "./lib/paths.mjs";
import { createHash } from "node:crypto";
import { chromium } from "playwright";
import { sentenceCues, splitSentences, toVtt } from "./lib/captions.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const contentDir = path.join(here, "..");
const cacheRoot = path.join(contentDir, ".cache", "render-cheap");
const config = JSON.parse(readFileSync(path.join(contentDir, "cheap.json"), "utf8"));

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const has = (name) => args.includes(`--${name}`);
const onlyPack = flag("pack");
const dryRun = has("dry-run");
const force = has("force");

const sha = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16);

function speak(script, cacheDir) {
  const key = sha(`${config.voiceId}|${config.ttsModel}|${script}`);
  const mp3 = path.join(cacheDir, `${key}.mp3`);
  const alignPath = path.join(cacheDir, `${key}.alignment.json`);
  if (existsSync(mp3) && existsSync(alignPath)) {
    console.log("   speech: cached");
    return { mp3, alignment: JSON.parse(readFileSync(alignPath, "utf8")) };
  }
  console.log(`   speech: ElevenLabs ${config.voiceName.split(" (")[0]}, ${script.length} chars`);
  const out = execFileSync(
    "elevenlabs",
    [
      "text-to-speech", "convert_with_timestamps",
      "--voice-id", config.voiceId,
      "--format", "json",
      "--output-format", config.outputFormat,
      "--json", JSON.stringify({ text: script, model_id: config.ttsModel }),
    ],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }
  );
  const res = JSON.parse(out);
  if (res.error) throw new Error(`ElevenLabs: ${JSON.stringify(res.error).slice(0, 300)}`);
  writeFileSync(mp3, Buffer.from(res.audio_base64, "base64"));
  writeFileSync(alignPath, JSON.stringify(res.alignment));
  return { mp3, alignment: res.alignment };
}

function durationOf(file) {
  return Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" }).trim());
}

// One PNG per caption cue: the poster card with the sentence in a caption box in
// the lower third, rendered by Chromium so wrapping and typography come from CSS.
// Frame 0 is the bare poster (used for poster-cheap.jpg and any lead-in gap).
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const frameHtml = (posterUrl, caption) => `<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0;width:1080px;height:1920px;overflow:hidden;background:#000}
  .bg{position:absolute;inset:0;width:1080px;height:1920px}
  .cap{position:absolute;left:70px;right:70px;bottom:300px;text-align:center;
       font:700 ${config.captionFontSize}px/1.25 Helvetica,Arial,sans-serif;color:#fff;
       text-shadow:0 0 6px #000,0 0 14px #000,0 2px 2px #000}
  .cap span{background:rgba(0,0,0,.55);padding:.15em .35em;border-radius:.2em;
       -webkit-box-decoration-break:clone;box-decoration-break:clone}
</style></head><body><img class="bg" src="${posterUrl}">${caption ? `<div class="cap"><span>${esc(caption)}</span></div>` : ""}</body></html>`;

async function renderFrames(packDir, cues, cacheDir) {
  const browser = await chromium.launch();
  const files = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
    // data URI: a page built with setContent has no file origin, so Chromium
    // would refuse a file:// image.
    // The poster's "Tap to play" hint makes no sense inside the video itself.
    const posterSvg = readFileSync(path.join(packDir, "poster.svg"), "utf8").replace(">Tap to play<", "><");
    const posterUrl = "data:image/svg+xml;base64," + Buffer.from(posterSvg).toString("base64");
    const captions = ["", ...cues.map((c) => c.text)];
    for (let i = 0; i < captions.length; i++) {
      await page.setContent(frameHtml(posterUrl, captions[i]), { waitUntil: "load" });
      const out = path.join(cacheDir, `frame-${String(i).padStart(2, "0")}.png`);
      await page.screenshot({ path: out, type: "png" });
      files.push(out);
    }
  } finally {
    await browser.close();
  }
  return files; // files[0] is the bare poster, files[i] matches cues[i-1]
}

// ffmpeg concat demuxer list: each cue's frame held for the cue's span, gaps
// between cues (and any lead-in) filled with the bare poster.
function concatList(frames, cues, durationS) {
  const lines = ["ffconcat version 1.0"];
  const add = (file, dur) => { if (dur > 0.01) lines.push(`file '${file}'`, `duration ${dur.toFixed(3)}`); };
  let t = 0;
  cues.forEach((c, i) => {
    add(frames[0], c.start - t);
    add(frames[i + 1], c.end - c.start);
    t = c.end;
  });
  add(frames[0], durationS - t);
  lines.push(`file '${frames[0]}'`); // concat demuxer needs the last file repeated to honour the final duration
  return lines.join("\n") + "\n";
}

const ids = readdirSync(packsDir).filter((id) => !onlyPack || id === onlyPack).sort();
if (onlyPack && ids.length === 0) {
  console.error(`no pack named ${onlyPack}`);
  process.exit(1);
}

let rendered = 0;
for (const id of ids) {
  const packDir = path.join(packsDir, id);
  const pack = JSON.parse(readFileSync(path.join(packDir, "pack.json"), "utf8"));
  console.log(`── ${id}`);
  if (pack.canonicalScript.trim().startsWith("[PLACEHOLDER]")) {
    console.log("   skip: script is still a placeholder\n");
    continue;
  }
  if (pack.renditions.video.variants?.cheap && !force) {
    console.log("   skip: cheap variant exists (use --force)\n");
    continue;
  }
  const script = pack.canonicalScript.trim();
  const sentences = splitSentences(script);
  console.log(`   script: ${script.split(/\s+/).length} words, ${script.length} chars, ${sentences.length} sentences`);
  if (dryRun) {
    sentences.forEach((s, i) => console.log(`     ${String(i + 1).padStart(2)}. ${s}`));
    console.log();
    continue;
  }

  const cacheDir = path.join(cacheRoot, id);
  mkdirSync(cacheDir, { recursive: true });
  const { mp3, alignment } = speak(script, cacheDir);
  const durationS = Math.round(durationOf(mp3) * 10) / 10;
  const cues = sentenceCues(script, alignment);

  writeFileSync(path.join(packDir, "captions-cheap.vtt"), toVtt(cues));

  const frames = await renderFrames(packDir, cues, cacheDir);
  execFileSync("ffmpeg", ["-y", "-v", "error", "-i", frames[0], "-vf", `scale=${config.width}:${config.height}`, "-q:v", "3", path.join(packDir, "poster-cheap.jpg")]);
  const list = path.join(cacheDir, "frames.txt");
  writeFileSync(list, concatList(frames, cues, durationS));

  console.log(`   ffmpeg: ${durationS} s, ${config.width}x${config.height}, ${cues.length} caption frames`);
  execFileSync("ffmpeg", [
    "-y", "-v", "error",
    "-f", "concat", "-safe", "0", "-i", list,
    "-i", mp3,
    "-vf", `scale=${config.width}:${config.height},fps=${config.fps}`,
    "-c:v", "libx264", "-preset", "veryfast", "-tune", "stillimage", "-crf", "26", "-pix_fmt", "yuv420p", "-r", String(config.fps),
    "-c:a", "aac", "-b:a", "128k",
    "-shortest", "-movflags", "+faststart",
    path.join(packDir, "video-cheap.mp4"),
  ]);

  pack.renditions.video.variants = {
    ...(pack.renditions.video.variants ?? {}),
    cheap: {
      src: "video-cheap.mp4",
      poster: "poster-cheap.jpg",
      durationS,
      // no captionsVtt, since the captions are burned in and a track would show them twice
      voiceId: config.voiceId,
      ttsModel: config.ttsModel,
      renderedAt: new Date().toISOString(),
    },
  };
  writeFileSync(path.join(packDir, "pack.json"), JSON.stringify(pack, null, 2) + "\n");
  rendered++;
  const mb = (execFileSync("stat", ["-f", "%z", path.join(packDir, "video-cheap.mp4")], { encoding: "utf8" }).trim() / 1e6).toFixed(1);
  console.log(`   written: video-cheap.mp4 (${mb} MB), poster-cheap.jpg, captions-cheap.vtt\n`);
}

if (!dryRun) console.log(`${rendered}/${ids.length} packs rendered. Next: npm run validate:packs && npm run sync:packs`);
