#!/usr/bin/env node
// Writes content/demo/, the placeholder content a fresh clone runs on. Dark
// rectangles stand in for photos and the video, and every text says it is a
// placeholder. The output is committed, so only rerun this after changing the
// pack schema, with npm run make:demo. Needs ffmpeg.
import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { demoDir, setDir } from "./lib/paths.mjs";
import { buildFeedFor } from "./build-feed.mjs";
import { generateMediaFor } from "./gen-cards.mjs";
import { POOL_QUOTA } from "./lib/filler-constants.mjs";
import { usedFillerIds } from "./lib/feed.mjs";

if (setDir !== demoDir) {
  console.error("Run this as npm run make:demo, which points the tools at content/demo/.");
  process.exit(1);
}

const ffmpeg = (...args) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args]);
const json = (rel, data) => {
  const file = path.join(demoDir, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
};

// ---- feed filler, 60 posts in three photo shapes
const SIZES = [[540, 675], [540, 540], [540, 360]];
const pool = [];
const handles = {};
mkdirSync(path.join(demoDir, "feed", "media"), { recursive: true });
for (const [category, quota] of Object.entries(POOL_QUOTA)) {
  handles[category] = Array.from({ length: quota * 2 }, (_, i) => ({
    author: `${category}.demo${i + 1}`,
    name: `${category[0].toUpperCase()}${category.slice(1)} Demo ${i + 1}`,
  }));
  for (let i = 0; i < quota; i++) {
    const n = pool.length + 1;
    const id = `f${String(n).padStart(2, "0")}`;
    const [width, height] = SIZES[n % SIZES.length];
    // a slightly different dark shade each, since no two pool photos may match
    const shade = (24 + n).toString(16).padStart(2, "0");
    ffmpeg("-f", "lavfi", "-i", `color=c=0x${shade.repeat(3)}:s=${width}x${height}`, "-frames:v", "1", path.join(demoDir, "feed", "media", `${id}.jpg`));
    pool.push({
      id, category, ...handles[category][i],
      caption: `Placeholder caption ${n}.`,
      likes: n * 37, comments: n, age: `${(n % 23) + 1}h`, width, height,
      source: { dataset: "demo", postId: String(n), year: 2026 },
    });
  }
}
json("feed/filler.json", pool);
json("feed/handles.json", handles);

// ---- five topics
const NAMES = ["alpha", "bravo", "charlie", "delta", "echo"];
const packs = [];
for (const name of NAMES) {
  const id = `${name}-demo`;
  const dir = path.join(demoDir, "packs", id);
  mkdirSync(dir, { recursive: true });
  const claim = `This is placeholder claim ${name}`;
  const url = `https://example.org/fact-check/${name}`;
  const script = `[PLACEHOLDER] This is where the fact-check text for claim ${name} goes. The second sentence explains the evidence. The third sentence says where the claim comes from. The last sentence gives the verdict.`;
  const result = (n, stance) => ({
    id: `r${n}`,
    title: `[PLACEHOLDER] Search result ${n} about claim ${name}`,
    url: stance === "corrective" ? url : `https://site${n}.example/${name}`,
    snippet: `Placeholder snippet for result ${n}.`,
    stance,
  });
  const pack = {
    id,
    claim: {
      text: claim, verdict: "false", factChecker: "Example Fact-Checker", factCheckUrl: url,
      source: {
        dataset: "demo", release: "demo", claimText: claim, label: "not_credible", originalLabel: "False",
        factCheckerDomain: "example.org", ifcn: false, datePublished: null, hydratedAt: "2026-01-01T00:00:00.000Z",
      },
    },
    canonicalScript: script,
    query: `placeholder claim ${name}`,
    queryKeywords: ["placeholder", "claim", name],
    renditions: {
      video: { src: "video.mp4", poster: "poster.svg", durationS: 10 },
      carousel: { cards: [1, 2, 3, 4, 5, 6].map((n) => `cards/card-${n}.svg`) },
      infographic: { src: "infographic.svg" },
      text: { body: script },
    },
    serp: ["misleading", "neutral", "misleading", "corrective", "neutral", "misleading", "neutral", "neutral"].map((s, i) => result(i + 1, s)),
    chatAnswer: `[PLACEHOLDER] This is where the chat answer about claim ${name} goes. It streams word by word, like a real assistant's reply.`,
  };
  const full = buildFeedFor(dir, pack, { pool, used: usedFillerIds(packs, id) });
  packs.push(full);
  json(`packs/${id}/pack.json`, full);
  generateMediaFor(dir, full);
  ffmpeg("-f", "lavfi", "-i", "color=c=0x1a1a1a:s=360x640:r=10:d=10", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-shortest",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", path.join(dir, "video.mp4"));
}
json("topics.json", packs.map((p) => p.id));

// ---- a short generic survey that shows every field type
const likert = (id, label) => ({ id, label, type: "likert7", required: true });
json("survey.json", {
  belief: '"{claim}" How believable is this statement to you?',
  pre: [
    { id: "age", label: "What is your age bracket?", type: "radio", options: ["18-34", "35-54", "55+"], required: true },
    likert("demo_scale_1", "Placeholder scale item 1."),
    likert("demo_scale_2", "Placeholder scale item 2."),
  ],
  exposure: [likert("demo_rating_1", "Placeholder rating item 1."), likert("demo_rating_2", "Placeholder rating item 2.")],
  post: [
    { id: "demo_comment", label: "Placeholder open question.", type: "textarea", required: true },
    { ...likert("attention_check", "To show you are paying attention, please select option 2 for this question."), testDefault: "2" },
  ],
});
console.log(`wrote ${path.relative(process.cwd(), demoDir)}`);
