#!/usr/bin/env node
// Screens the Instagram sample in $BERD_DIR, picks twice the pool quota per
// category, and writes the candidates and a review page. With --upscale it
// sharpens each candidate photo that has no file in $BERD_DIR/upscaled/ on
// Replicate (recraft-ai/recraft-crisp-upscale). That step needs
// REPLICATE_API_TOKEN (environment or app/.env.local)
// and costs money.
//
// Usage:
//   node content/tools/filler-candidates.mjs [--berd-dir D]
//   node content/tools/filler-candidates.mjs --upscale [--berd-dir D]
//
// Writes $BERD_DIR/candidates.json, $BERD_DIR/review-candidates.html and
// private/feed/filler-source.json. Open the review page from disk, keep the
// quota per category, download selection.json and put it in private/feed/.
// Then run build-filler.mjs.
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { feedDir } from "./lib/paths.mjs";
import {
  SCREEN_VERSION,
  SEED,
  POOL_QUOTA,
  UPSCALE_MODEL,
  berdDirFrom,
  extractPost,
  screenPost,
  screenCounts,
  cleanCaption,
  userOf,
  pickCandidates,
} from "./lib/filler.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const contentDir = path.join(here, "..");
const rootDir = path.join(contentDir, "..");

const args = process.argv.slice(2);
const berdDir = berdDirFrom(args, process.env, rootDir, path.resolve);
const upscale = args.includes("--upscale");

const SOURCE = {
  citation:
    "Seungbae Kim, Jyun-Yu Jiang, Masaki Nakada, Jinyoung Han and Wei Wang. 2020. Multimodal Post Attentive Profiling for Influencer Marketing. In Proceedings of The Web Conference 2020 (WWW '20).",
  doi: "10.1145/3366423.3380052",
  name: "Instagram Influencer Dataset",
  accessed: "2026-12-03",
};

// ------------------------------------------------------------- read sample

function readSample() {
  const manifest = path.join(berdDir, "sample", "manifest.tsv");
  if (!existsSync(manifest)) {
    console.error(`No sample at ${manifest}. Set --berd-dir or BERD_DIR.`);
    process.exit(1);
  }
  const posts = [];
  const sampleSize = Object.fromEntries(Object.keys(POOL_QUOTA).map((c) => [c, 0]));
  const skipped = { malformed: 0, missing: 0, unparsable: 0 };
  for (const line of readFileSync(manifest, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const cols = line.split("\t");
    if (cols.length < 4) {
      skipped.malformed++;
      continue;
    }
    const [category, , , file] = cols;
    const infoPath = path.join(berdDir, "sample", category, file);
    if (!existsSync(infoPath)) {
      skipped.missing++;
      continue;
    }
    let info;
    try {
      info = JSON.parse(readFileSync(infoPath, "utf8"));
    } catch {
      skipped.unparsable++;
      continue;
    }
    sampleSize[category] = (sampleSize[category] ?? 0) + 1;
    posts.push(extractPost(info, { category, file }));
  }
  return { posts, sampleSize, skipped };
}

// The 256 px photo, sample-images/<category>/<stem>.jpg, relative to berdDir.
const photoOf = (p) => `sample-images/${p.category}/${p.file.replace(/\.info$/, "")}.jpg`;

function upscaledOf(postId) {
  const dir = path.join(berdDir, "upscaled");
  if (!existsSync(dir)) return null;
  const hit = readdirSync(dir).find((f) => f.startsWith(`${postId}.`) && !f.endsWith(".json") && !f.startsWith("."));
  return hit ? `upscaled/${hit}` : null;
}

// ------------------------------------------------------------------ upscale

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

// Runs curl with an optional config on stdin, so the token never reaches the
// command line. Resolves with stdout as text.
function curl(curlArgs, config = "") {
  return new Promise((resolve, reject) => {
    const child = spawn("curl", ["-sS", "--max-time", "120", ...(config ? ["-K", "-"] : []), ...curlArgs]);
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(`curl exited ${code}: ${err.trim()}`))));
    child.stdin.end(config);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function upscaleOne(candidate, auth) {
  const dir = path.join(berdDir, "upscaled");
  mkdirSync(dir, { recursive: true });
  const src = path.join(berdDir, candidate.photo);
  const uri = "data:image/jpeg;base64," + readFileSync(src).toString("base64");
  const bodyPath = path.join(dir, `.${candidate.postId}.body.json`);
  writeFileSync(bodyPath, JSON.stringify({ input: { image: uri } }));
  let p;
  try {
    p = JSON.parse(
      await curl(
        ["-X", "POST", "-H", "Content-Type: application/json", "-H", "Prefer: wait=60", "--data", `@${bodyPath}`,
          `https://api.replicate.com/v1/models/${UPSCALE_MODEL}/predictions`],
        auth,
      ),
    );
  } finally {
    rmSync(bodyPath, { force: true });
  }
  for (let i = 0; i < 60; i++) {
    if (["succeeded", "failed", "canceled"].includes(p.status) || !p.urls) break;
    await sleep(2000);
    p = JSON.parse(await curl([p.urls.get], auth));
  }
  if (p.status !== "succeeded") throw new Error(String(p.error ?? p.detail ?? p.status).slice(0, 200));
  const url = Array.isArray(p.output) ? p.output[0] : p.output;
  let ext = url.split("?")[0].split(".").pop().toLowerCase();
  if (!["jpg", "jpeg", "png", "webp"].includes(ext)) ext = "png";
  const name = `${candidate.postId}.${ext}`;
  await curl(["-L", "-o", path.join(dir, name), url]);
  return { file: `upscaled/${name}`, version: p.version ?? null };
}

// Three at a time, as the trial did. A failure is reported and leaves the
// candidate with upscaled null.
async function upscaleAll(candidates) {
  const todo = candidates.filter((c) => !c.upscaled);
  console.log(`Upscaling ${todo.length} photos with ${UPSCALE_MODEL}.`);
  const auth = `header = "Authorization: Bearer ${token()}"\n`;
  let version = null;
  const failed = [];
  let next = 0;
  async function worker() {
    while (next < todo.length) {
      const c = todo[next++];
      try {
        const r = await upscaleOne(c, auth);
        c.upscaled = r.file;
        version = r.version ?? version;
        console.log(`  ok ${c.postId}`);
      } catch (e) {
        failed.push(c.postId);
        console.error(`  failed ${c.postId} (${c.category}): ${e.message}`);
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  if (failed.length) console.error(`${failed.length} upscales failed: ${failed.join(", ")}`);
  return version;
}

// -------------------------------------------------------------- review page

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function reviewPage(candidates, preselect) {
  const cards = [];
  for (const category of Object.keys(POOL_QUOTA)) {
    const group = candidates.filter((c) => c.category === category);
    cards.push(`<h2 id="cat-${category}">${esc(category)} <small>${group.length} candidates, keep ${POOL_QUOTA[category]}</small></h2><div class="row">`);
    for (const c of group) {
      const src = c.upscaled ?? c.photo;
      cards.push(
        `<article data-id="${esc(c.postId)}" data-cat="${esc(category)}">` +
          `<img src="${esc(src)}" loading="lazy" alt="">` +
          (c.upscaled ? "" : `<p class="warn">Not sharpened yet, showing the 256 px original</p>`) +
          `<p class="m">${(c.likes ?? 0).toLocaleString("en-US")} likes, ${c.comments ?? 0} comments, ${c.year ?? "?"}</p>` +
          `<p class="cap">${esc(c.caption)}</p>` +
          `<p class="a">${esc(c.alt)}</p>` +
          `<p class="id">${esc(c.postId)}</p>` +
          `</article>`,
      );
    }
    cards.push("</div>");
  }
  const data = JSON.stringify({ quota: POOL_QUOTA, screenVersion: SCREEN_VERSION, preselect }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Feed filler candidates</title>
<style>
body{font:15px/1.4 -apple-system,system-ui,sans-serif;margin:0;background:#f4f4f4;color:#111}
main{padding:16px 24px 80px}
.bar{position:sticky;top:0;z-index:2;background:#111;color:#fff;padding:10px 24px;display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center;font-size:13px}
.bar .c{white-space:nowrap}.bar .c.done{color:#7ee787}.bar .c.over{color:#ff7b72}
.bar a{color:inherit;text-decoration:none}
.bar input,.bar select,.bar button{font:inherit}
.bar button{background:#fff;color:#111;border:0;border-radius:4px;padding:4px 10px;cursor:pointer}
.row{display:flex;flex-wrap:wrap;gap:20px;align-items:flex-start}
article{width:390px;background:#fff;border:3px solid #ddd;cursor:pointer;opacity:.55}
article.keep{border-color:#1a7f37;opacity:1}
body.only-kept article:not(.keep){display:none}
article img{width:100%;height:auto;display:block}
article p{margin:8px 12px;white-space:pre-wrap}
.m{font-weight:600}.a{color:#888;font-size:12px}.id{color:#aaa;font-size:11px}.warn{color:#b35900;font-size:12px}
h2{margin:32px 0 12px;text-transform:capitalize}small{font-weight:400;color:#777;font-size:13px;text-transform:none}
</style></head><body>
<div class="bar"><span id="counts"></span>
<label><input type="checkbox" id="only"> show only kept</label>
<label>picked by <input id="pickedBy" size="12"></label>
<label>status <select id="status"><option>provisional</option><option>final</option></select></label>
<button id="dl">Download selection.json</button></div>
<main><h1>Feed filler candidates</h1>
<p>Each card is at the feed's phone width (390 px) with the photo at its own ratio. Click a card to keep or drop it. Choices stay in this browser across reloads. Captions are cleaned as the pool will show them. The grey line is Instagram's photo description.</p>
${cards.join("\n")}
</main>
<script id="data" type="application/json">${data}</script>
<script>
(function () {
  var D = JSON.parse(document.getElementById("data").textContent);
  var KEY = "filler-review:";
  var cards = Array.prototype.slice.call(document.querySelectorAll("article"));
  var pre = new Set(D.preselect || []);
  function get(k, d) { try { var v = localStorage.getItem(KEY + k); return v === null ? d : v; } catch (e) { return d; } }
  function set(k, v) { try { localStorage.setItem(KEY + k, v); } catch (e) {} }
  cards.forEach(function (el) {
    var id = el.dataset.id;
    var state = get(id, pre.has(id) ? "keep" : "drop");
    el.classList.toggle("keep", state === "keep");
    el.addEventListener("click", function () {
      var on = !el.classList.contains("keep");
      el.classList.toggle("keep", on);
      set(id, on ? "keep" : "drop");
      counts();
    });
  });
  function kept() { return cards.filter(function (el) { return el.classList.contains("keep"); }); }
  function counts() {
    var k = kept();
    var html = Object.keys(D.quota).map(function (cat) {
      var n = k.filter(function (el) { return el.dataset.cat === cat; }).length;
      var q = D.quota[cat];
      return '<a href="#cat-' + cat + '" class="c' + (n === q ? " done" : n > q ? " over" : "") + '">' + cat + " " + n + "/" + q + "</a>";
    }).join("");
    var total = Object.keys(D.quota).reduce(function (s, c) { return s + D.quota[c]; }, 0);
    document.getElementById("counts").innerHTML = html + ' <span class="c">total ' + k.length + "/" + total + "</span>";
  }
  var only = document.getElementById("only");
  only.checked = get("_only", "0") === "1";
  document.body.classList.toggle("only-kept", only.checked);
  only.addEventListener("change", function () { document.body.classList.toggle("only-kept", only.checked); set("_only", only.checked ? "1" : "0"); });
  var by = document.getElementById("pickedBy");
  by.value = get("_pickedBy", "");
  by.addEventListener("input", function () { set("_pickedBy", by.value); });
  var st = document.getElementById("status");
  st.value = get("_status", "provisional");
  st.addEventListener("change", function () { set("_status", st.value); });
  document.getElementById("dl").addEventListener("click", function () {
    var sel = {
      status: st.value,
      pickedBy: by.value.trim(),
      date: new Date().toISOString().slice(0, 10),
      screenVersion: D.screenVersion,
      keep: kept().map(function (el) { return el.dataset.id; })
    };
    var blob = new Blob([JSON.stringify(sel, null, 2) + "\\n"], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "selection.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
  });
  counts();
})();
</script>
</body></html>
`;
}

// --------------------------------------------------------------------- main

const { posts, sampleSize, skipped } = readSample();
const hasPhoto = (p) => existsSync(path.join(berdDir, photoOf(p)));
const counts = screenCounts(posts, hasPhoto);
const survivors = posts.filter((p) => screenPost(p, { hasPhoto: hasPhoto(p) }).pass);
// --factor N sets how many candidates per quota slot are shown, default 2.
const factorArg = args.indexOf("--factor");
const factor = factorArg >= 0 ? Number(args[factorArg + 1]) : 2;
if (!Number.isInteger(factor) || factor < 1) {
  console.error("--factor must be a positive integer");
  process.exit(1);
}
// --factor-for <category>=N overrides the factor for one category, repeatable.
// A thin category can then show every survivor it has.
const factorFor = {};
for (let i = 0; i < args.length; i++) {
  if (args[i] !== "--factor-for") continue;
  const [cat, n] = String(args[i + 1] ?? "").split("=");
  if (!(cat in POOL_QUOTA) || !Number.isInteger(Number(n)) || Number(n) < 1) {
    console.error(`--factor-for wants <category>=<positive integer>, got "${args[i + 1]}"`);
    process.exit(1);
  }
  factorFor[cat] = Number(n);
}
const factorOf = (cat) => factorFor[cat] ?? factor;
const picked = Object.keys(POOL_QUOTA).flatMap((cat) =>
  pickCandidates(survivors.filter((p) => p.category === cat), { factor: factorOf(cat) }),
);

const candidates = picked.map((p) => ({
  postId: p.postId,
  category: p.category,
  file: p.file,
  caption: cleanCaption(p.caption, { user: userOf(p) }),
  likes: p.likes,
  comments: p.comments,
  year: p.year,
  alt: p.alt,
  photo: photoOf(p),
  upscaled: upscaledOf(p.postId),
}));

const candidatesPath = path.join(berdDir, "candidates.json");
let modelVersion = null;
if (existsSync(candidatesPath)) {
  try {
    modelVersion = JSON.parse(readFileSync(candidatesPath, "utf8")).modelVersion ?? null;
  } catch {}
}
if (upscale) modelVersion = (await upscaleAll(candidates)) ?? modelVersion;

writeFileSync(
  candidatesPath,
  JSON.stringify({ screenVersion: SCREEN_VERSION, seed: SEED, model: UPSCALE_MODEL, modelVersion, candidates }, null, 2) + "\n",
);

let preselect = [];
const selectionPath = path.join(feedDir, "selection.json");
if (existsSync(selectionPath)) {
  try {
    preselect = JSON.parse(readFileSync(selectionPath, "utf8")).keep ?? [];
  } catch {
    console.error("private/feed/selection.json does not parse, nothing preselected.");
  }
}
const reviewPath = path.join(berdDir, "review-candidates.html");
writeFileSync(reviewPath, reviewPage(candidates, preselect));

const perCategory = Object.fromEntries(Object.keys(POOL_QUOTA).map((c) => [c, candidates.filter((x) => x.category === c).length]));
// No usernames, file names or Drive ids, since this file is committed.
const source = {
  dataset: SOURCE,
  seed: SEED,
  sampleSize,
  sampled: posts.length,
  screenVersion: SCREEN_VERSION,
  screen: counts,
  // Candidates per pool slot. Rerun with the same values, or posts already
  // kept in selection.json can drop out of the candidate list.
  candidateFactor: Object.fromEntries(Object.keys(POOL_QUOTA).map((cat) => [cat, factorOf(cat)])),
  candidatesPerCategory: perCategory,
  upscale: { model: UPSCALE_MODEL, version: modelVersion },
};
writeFileSync(path.join(feedDir, "filler-source.json"), JSON.stringify(source, null, 2) + "\n");

// ------------------------------------------------------------------- report

const skippedTotal = skipped.malformed + skipped.missing + skipped.unparsable;
console.log(`Sample ${posts.length} posts read from ${berdDir}`);
console.log(`Skipped manifest rows ${skippedTotal} (malformed ${skipped.malformed}, .info missing ${skipped.missing}, unparsable ${skipped.unparsable})`);
console.log("\nScreen version " + SCREEN_VERSION);
console.log(`  ${"sampled".padEnd(12)} ${String(posts.length).padStart(5)}`);
for (const c of counts) console.log(`  ${c.id.padEnd(12)} ${String(c.remaining).padStart(5)}  ${c.label}`);
console.log("\nCandidates per category (survivors, picked, wanted)");
for (const [cat, quota] of Object.entries(POOL_QUOTA)) {
  const s = survivors.filter((p) => p.category === cat).length;
  const flag = perCategory[cat] < factorOf(cat) * quota ? "  SHORT" : "";
  console.log(`  ${cat.padEnd(10)} ${String(s).padStart(4)} ${String(perCategory[cat]).padStart(4)} / ${factorOf(cat) * quota}${flag}`);
}
const sharp = candidates.filter((c) => c.upscaled).length;
console.log(`\n${candidates.length} candidates, ${sharp} sharpened, ${candidates.length - sharp} not yet.`);
console.log(`Preselected from selection.json ${preselect.length}`);
console.log(`Wrote ${candidatesPath}`);
console.log(`Wrote ${reviewPath}`);
console.log(`Wrote ${path.join(feedDir, "filler-source.json")}`);
