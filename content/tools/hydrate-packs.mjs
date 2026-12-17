#!/usr/bin/env node
// Hydrates pack claim metadata from a pinned claimreview-data release snapshot
// (https://github.com/MartinoMensio/claimreview-data). Downloads and caches the
// release zip under content/.cache/, matches each pack's queryKeywords against
// the cleaned claim reviews, and (with --apply) writes verdict, fact-checker,
// review URL and full provenance into pack.json.
//
// Usage (snapshot source, default):
//   node content/tools/hydrate-packs.mjs --release 2026_08_01            # dry run, show candidates
//   node content/tools/hydrate-packs.mjs --release 2026_08_01 --apply    # apply best candidate per pack
//   node content/tools/hydrate-packs.mjs --release 2026_08_01 --pack <id> --pick 2 --apply
//
// Usage (Google Fact Check Tools API, needs FACTCHECK_API_KEY in env or app/.env.local):
//   node content/tools/hydrate-packs.mjs --source google [--pack <id>] [--query "terms"] [--pick N --apply]
//
// Usage (browse the snapshot for stimulus candidates, claim-first workflow):
//   node content/tools/hydrate-packs.mjs --release 2026_08_01 --browse [--grep coffee] [--since 2020] [--checker snopes] [--limit 60]
//
// Usage (claim-first: create a pack skeleton from one snapshot record):
//   node content/tools/hydrate-packs.mjs --release 2026_08_01 --create <pack-id> --from <review-url> [--force]
//   Writes private/packs/<id>/pack.json (claim, verdict, provenance, [PLACEHOLDER]
//   script/serp/chatAnswer, and pack.feed built from the filler pool in
//   private/feed/ with its photos copied into feed/) plus placeholder media,
//   then prints next steps.
//   Write canonicalScript by hand afterwards; validate.mjs flags [PLACEHOLDER]
//   drafts instead of failing them on word count.
//
// Invariant: --apply and --create both set pack.claim.text to
// normalizeClaim() of the matched record's own wording, so claim.text and
// claim.source.claimText can never drift apart (validate.mjs enforces this
// via claimMatchesSource).
//
// Re-run with a newer --release closer to launch to refresh all provenance.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { packsDir } from "./lib/paths.mjs";
import {
  browseCandidates,
  canonicalUrl,
  buildPackSkeleton,
  datePublished,
  normalizeClaim,
  stableHash,
  LABEL_TO_VERDICT,
  PRETTY_NAMES,
} from "./lib/claims.mjs";
import { generateMediaFor } from "./gen-cards.mjs";
import { fetchPlaceholderFor } from "./fetch-placeholders.mjs";
import { buildFeedFor } from "./build-feed.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const contentDir = path.join(here, "..");
const cacheDir = path.join(contentDir, ".cache");

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const has = (name) => args.includes(`--${name}`);

const source = flag("source") ?? "snapshot";
const release = flag("release");
if (source === "snapshot" && !release) {
  console.error("--release <tag> is required for the snapshot source, e.g. --release 2026_08_01");
  process.exit(1);
}
const onlyPack = flag("pack");
const queryOverride = flag("query");
const pick = flag("pick") ? Number(flag("pick")) : 0;
const apply = has("apply");

function factCheckApiKey() {
  if (process.env.FACTCHECK_API_KEY) return process.env.FACTCHECK_API_KEY;
  const envFile = path.join(contentDir, "..", "app", ".env.local");
  if (existsSync(envFile)) {
    const m = readFileSync(envFile, "utf8").match(/^FACTCHECK_API_KEY=(.+)$/m);
    if (m) return m[1].trim();
  }
  console.error("FACTCHECK_API_KEY not found (env or app/.env.local). See README, 'Google Fact Check Tools API'.");
  process.exit(1);
}

// Map Google's free-text ratings onto our verdict enum; null = unusable for debunking
function verdictFromTextualRating(rating) {
  const r = (rating ?? "").toLowerCase();
  if (r.includes("mostly false")) return "mostly-false";
  if (r.includes("pants on fire") || r.includes("false") || r.includes("incorrect") || r.includes("fake")) return "false";
  if (r.includes("misleading") || r.includes("missing context") || r.includes("needs context") || r.includes("unproven"))
    return "misleading";
  return null;
}

async function googleCandidates(pack) {
  const query = queryOverride ?? pack.query;
  const url =
    "https://factchecktools.googleapis.com/v1alpha1/claims:search?languageCode=en&pageSize=8" +
    `&query=${encodeURIComponent(query)}&key=${factCheckApiKey()}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`claims:search HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  const out = [];
  for (const claim of data.claims ?? []) {
    const review = claim.claimReview?.[0];
    if (!review?.url || !review.publisher?.site) continue;
    const verdict = verdictFromTextualRating(review.textualRating);
    out.push({ google: { claim, review }, verdict, rating: review.textualRating ?? "?" });
  }
  return out.slice(0, 5);
}

function applyGoogleCandidate(pack, packDir, cand) {
  const { claim, review } = cand.google;
  pack.claim.text = normalizeClaim(claim.text ?? "");
  pack.claim.verdict = cand.verdict;
  pack.claim.factChecker = PRETTY_NAMES[review.publisher.site] ?? review.publisher.name ?? review.publisher.site;
  pack.claim.factCheckUrl = review.url;
  pack.claim.source = {
    dataset: "google-factcheck-tools-api",
    release: `live-${new Date().toISOString().slice(0, 10)}`,
    claimText: claim.text ?? "",
    label: review.textualRating ?? "",
    originalLabel: review.textualRating ?? null,
    factCheckerDomain: review.publisher.site,
    ifcn: false, // API does not expose IFCN status
    datePublished: review.reviewDate ?? null,
    hydratedAt: new Date().toISOString(),
  };
  writeFileSync(path.join(packDir, "pack.json"), JSON.stringify(pack, null, 2) + "\n");
}

function loadSnapshot() {
  const jsonPath = path.join(cacheDir, release, "claim_reviews.json");
  if (!existsSync(jsonPath)) {
    mkdirSync(cacheDir, { recursive: true });
    const zipPath = path.join(cacheDir, `${release}.zip`);
    if (!existsSync(zipPath)) {
      const url = `https://github.com/MartinoMensio/claimreview-data/releases/download/${release}/${release}.zip`;
      console.log(`downloading snapshot ${release} (~300 MB, cached after first run)...`);
      execFileSync("curl", ["-fSL", "--retry", "3", "-o", zipPath, url], { stdio: "inherit" });
    }
    console.log("extracting claim_reviews.json...");
    execFileSync("unzip", ["-o", "-q", zipPath, `${release}/claim_reviews.json`, "-d", cacheDir]);
  }
  console.log(`loading ${jsonPath}...`);
  return JSON.parse(readFileSync(jsonPath, "utf8"));
}

function candidatesFor(pack, reviews) {
  const keywords = pack.queryKeywords.map((k) => k.toLowerCase());
  const scored = [];
  for (const r of reviews) {
    const verdict = LABEL_TO_VERDICT[r.label];
    if (!verdict) continue;
    if (!r.review_url || !r.fact_checker?.domain) continue;
    const text = (Array.isArray(r.claim_text) ? r.claim_text.join(" ") : String(r.claim_text)).toLowerCase();
    const hits = keywords.filter((k) => text.includes(k)).length;
    if (hits < 2) continue;
    const ifcn = Boolean(r.fact_checker?.ifcn_url);
    // prefer more keyword hits, then IFCN signatories, then shorter (more focused) claims
    scored.push({ r, hits, ifcn, len: text.length });
  }
  scored.sort((a, b) => b.hits - a.hits || Number(b.ifcn) - Number(a.ifcn) || a.len - b.len);
  return scored.slice(0, 5);
}

function applyCandidate(pack, packDir, cand) {
  const r = cand.r;
  const claimText = Array.isArray(r.claim_text) ? r.claim_text[0] : String(r.claim_text);
  const review = r.reviews?.[0] ?? {};
  pack.claim.text = normalizeClaim(claimText);
  pack.claim.verdict = LABEL_TO_VERDICT[r.label];
  pack.claim.factChecker = PRETTY_NAMES[r.fact_checker.domain] ?? r.fact_checker.name ?? r.fact_checker.domain;
  pack.claim.factCheckUrl = r.review_url;
  pack.claim.source = {
    dataset: "MartinoMensio/claimreview-data",
    release,
    claimText,
    label: r.label,
    originalLabel: review.original_label ?? null,
    factCheckerDomain: r.fact_checker.domain,
    ifcn: Boolean(r.fact_checker.ifcn_url),
    datePublished: review.date_published ?? null,
    hydratedAt: new Date().toISOString(),
  };
  writeFileSync(path.join(packDir, "pack.json"), JSON.stringify(pack, null, 2) + "\n");
}

const reviews = source === "snapshot" ? loadSnapshot() : null;
if (source === "snapshot") console.log(`snapshot ${release}: ${reviews.length} cleaned claim reviews\n`);
else console.log("source: Google Fact Check Tools API (live index)\n");

if (has("browse")) {
  if (source !== "snapshot") {
    console.error("--browse works on the snapshot source only");
    process.exit(1);
  }
  const cands = browseCandidates(reviews, {
    grep: flag("grep"),
    since: flag("since"),
    checker: flag("checker"),
    limit: flag("limit") ? Number(flag("limit")) : 80,
  });
  console.log(`${cands.length} candidates (English, IFCN, original rating "False", statement-shaped${flag("grep") ? `, grep /${flag("grep")}/i` : ", health topics"})\n`);
  cands.forEach((c, i) => {
    console.log(`[${String(i).padStart(2)}] ${c.claim}`);
    console.log(`     ${c.domain} · ${(c.date ?? "undated").slice(0, 10)} · "${c.rating.slice(0, 90)}"`);
    console.log(`     ${c.url}\n`);
  });
  process.exit(0);
}

if (has("create")) {
  if (source !== "snapshot") {
    console.error("--create only works with the snapshot source (needs --release)");
    process.exit(1);
  }
  const id = flag("create");
  const fromUrl = flag("from");
  if (!fromUrl) {
    console.error("--create <pack-id> requires --from <review-url>");
    process.exit(1);
  }

  const target = canonicalUrl(fromUrl);
  const matches = reviews.filter((r) => r.review_url && canonicalUrl(r.review_url) === target);
  if (matches.length === 0) {
    const sharedPrefixLen = (a, b) => {
      let n = 0;
      while (n < a.length && n < b.length && a[n] === b[n]) n++;
      return n;
    };
    const closest = reviews
      .filter((r) => r.review_url)
      .map((r) => ({ url: r.review_url, shared: sharedPrefixLen(canonicalUrl(r.review_url), target) }))
      .sort((a, b) => b.shared - a.shared)
      .slice(0, 3);
    console.error(`no record found with review_url matching ${fromUrl}`);
    console.error("closest URLs in the snapshot:");
    closest.forEach((c) => console.error(`  ${c.url}`));
    process.exit(1);
  }
  matches.sort((a, b) => (datePublished(b) ?? "").localeCompare(datePublished(a) ?? ""));
  const record = matches[0];

  const packDir = path.join(packsDir, id);
  if (existsSync(packDir) && !has("force")) {
    console.error(`private/packs/${id}/ already exists (use --force to overwrite)`);
    process.exit(1);
  }

  let pack;
  try {
    pack = buildPackSkeleton(record, { id, release });
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }

  // buildFeedFor picks only posts that no other pack's feed uses, and checks
  // every filler photo before it creates packDir/feed. A failure here, such as
  // a pool with only the reserve left, leaves no empty pack folder behind.
  try {
    pack = buildFeedFor(packDir, pack);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  mkdirSync(packDir, { recursive: true });
  writeFileSync(path.join(packDir, "pack.json"), JSON.stringify(pack, null, 2) + "\n");
  generateMediaFor(packDir, pack);
  fetchPlaceholderFor(packDir, stableHash(id));

  console.log(`\ncreated private/packs/${id}/`);
  console.log(`  claim:    ${pack.claim.text}`);
  console.log(`  checker:  ${pack.claim.factChecker}`);
  console.log(`  rating:   ${pack.claim.source.originalLabel ?? pack.claim.source.label}`);
  console.log(`  url:      ${pack.claim.factCheckUrl}`);
  console.log(`  keywords: ${pack.queryKeywords.join(", ")}`);
  console.log("\nnext: write canonicalScript, then npm run validate:packs && npm run sync:packs");
  process.exit(0);
}

const ids = readdirSync(packsDir).filter((id) => !onlyPack || id === onlyPack);
let applied = 0;

for (const id of ids) {
  const packDir = path.join(packsDir, id);
  const pack = JSON.parse(readFileSync(path.join(packDir, "pack.json"), "utf8"));

  if (source === "google") {
    const cands = await googleCandidates(pack);
    console.log(`── ${id} (query: "${queryOverride ?? pack.query}")`);
    if (cands.length === 0) {
      console.log("   NO MATCH via Google — keep current metadata or try --query\n");
      continue;
    }
    cands.forEach((c, i) => {
      console.log(
        `   [${i}] ${c.verdict ?? "UNMAPPED"} ("${c.rating}") · ${c.google.review.publisher.site}\n       "${(c.google.claim.text ?? "").slice(0, 110)}"\n       ${c.google.review.url}`
      );
    });
    if (apply) {
      const chosen = cands[Math.min(pick, cands.length - 1)];
      if (!chosen.verdict) {
        console.log(`   NOT APPLIED — rating "${chosen.rating}" does not map to a verdict; pick another candidate`);
      } else {
        applyGoogleCandidate(pack, packDir, chosen);
        applied++;
        console.log(`   APPLIED [${Math.min(pick, cands.length - 1)}] -> verdict=${pack.claim.verdict}, factChecker=${pack.claim.factChecker}`);
      }
    }
    console.log();
    continue;
  }

  const cands = candidatesFor(pack, reviews);
  console.log(`── ${id} (keywords: ${pack.queryKeywords.join(", ")})`);
  if (cands.length === 0) {
    console.log("   NO MATCH in snapshot — keep hand-authored metadata or adjust queryKeywords\n");
    continue;
  }
  cands.forEach((c, i) => {
    const text = (Array.isArray(c.r.claim_text) ? c.r.claim_text[0] : c.r.claim_text).slice(0, 110);
    console.log(
      `   [${i}] ${c.hits} hits ${c.ifcn ? "IFCN" : "    "} ${c.r.label} · ${c.r.fact_checker.domain}\n       "${text}"\n       ${c.r.review_url}`
    );
  });
  if (apply) {
    const chosen = cands[Math.min(pick, cands.length - 1)];
    applyCandidate(pack, packDir, chosen);
    applied++;
    console.log(`   APPLIED [${Math.min(pick, cands.length - 1)}] -> verdict=${pack.claim.verdict}, factChecker=${pack.claim.factChecker}`);
  }
  console.log();
}

if (apply) {
  console.log(`${applied}/${ids.length} packs hydrated from ${source === "google" ? "Google Fact Check API" : `release ${release}`}. Run validate + sync next:`);
  console.log("  npm run validate:packs && npm run sync:packs");
} else {
  console.log("dry run only — re-run with --apply (optionally --pack <id> --pick <n>) to write pack.json");
}
