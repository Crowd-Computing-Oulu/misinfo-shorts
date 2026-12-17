import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeEntities,
  normalizeClaim,
  isFalseRating,
  isStatementShaped,
  browseCandidates,
  claimMatchesSource,
  canonicalUrl,
  keywordsFromClaim,
  buildPackSkeleton,
  stableHash,
  PRETTY_NAMES,
  LABEL_TO_VERDICT,
} from "./claims.mjs";
import { PackSchema } from "../../schema.ts";
import { composeFeed } from "./feed.mjs";

// A schema-valid feed for fixtures; the skeleton never carries pack.feed.
const fixtureFeed = () =>
  composeFeed(
    Array.from({ length: 8 }, (_, i) => ({ id: `f0${i + 1}`, author: `f${i}`, name: `F ${i}`, caption: "c", likes: 1, comments: 1, age: "1h", width: 1080, height: 1350 })),
    { unitAt: 4 }
  );

test("decodeEntities handles the entities that leak from ClaimReview markup", () => {
  assert.equal(decodeEntities("&quot;Salt&quot; is safe&nbsp;to eat &amp; cheap"), '"Salt" is safe to eat & cheap');
  assert.equal(decodeEntities("no entities"), "no entities");
});

test("normalizeClaim strips wrapping quotes, trailing period, collapses whitespace, capitalizes", () => {
  assert.equal(normalizeClaim('"eating  carrots sharpens your eyes."'), "Eating carrots sharpens your eyes");
  assert.equal(normalizeClaim("UV lamps cure colds."), "UV lamps cure colds");
  assert.equal(normalizeClaim("  already Clean  "), "Already Clean");
});

test("isFalseRating accepts outright false ratings and rejects hedged ones", () => {
  assert.equal(isFalseRating("False"), true);
  assert.equal(isFalseRating("False. Food authorities say salt is safe."), true);
  assert.equal(isFalseRating("Incorrect"), true);
  assert.equal(isFalseRating("Pants on Fire"), true);
  assert.equal(isFalseRating("Mostly False"), false);
  assert.equal(isFalseRating("Misleading"), false);
  assert.equal(isFalseRating("Unproven"), false);
  assert.equal(isFalseRating("Will Not Detox"), false);
  assert.equal(isFalseRating("Nutrients Safe"), false);
});

test("isStatementShaped rejects questions, media-forensic openers, headlines and extremes of length", () => {
  assert.equal(isStatementShaped("Eating carrots will give you night vision."), true);
  assert.equal(isStatementShaped("Does coffee cause headaches?"), false);
  assert.equal(isStatementShaped("Video shows a doctor admitting vaccines cause autism"), false);
  assert.equal(isStatementShaped("Pineapple Juice Does Detox Your Whole Body"), false);
  assert.equal(isStatementShaped("Too short."), false);
  assert.equal(isStatementShaped("x".repeat(200)), false);
});

const rec = (over) => ({
  claim_text: ["Eating carrots gives you night vision."],
  label: "not_credible",
  review_url: "https://example.org/fc/carrots",
  fact_checker: { name: "example", domain: "example.org", language: "English", ifcn_url: "https://ifcn/example" },
  reviews: [{ original_label: "False", date_published: "2024-03-01" }],
  ...over,
});

test("browseCandidates keeps English, outright-false, health, statement-shaped records and dedupes", () => {
  const reviews = [
    rec(),
    rec({ claim_text: ["eating carrots gives you night vision"] }), // dup after normalization
    rec({ label: "credible" }),
    rec({ reviews: [{ original_label: "Mostly False", date_published: "2024-01-01" }] }),
    rec({ fact_checker: { name: "x", domain: "x.de", language: "German", ifcn_url: "u" } }),
    rec({ claim_text: ["Trump said carrots cure cancer"] }), // political/transient
    rec({ claim_text: ["A senator resigned yesterday over a scandal"] }), // not health
  ];
  const out = browseCandidates(reviews);
  assert.equal(out.length, 1);
  assert.equal(out[0].claim, "Eating carrots gives you night vision.");
  assert.equal(out[0].rating, "False");
  assert.equal(out[0].url, "https://example.org/fc/carrots");
});

test("browseCandidates --grep bypasses the health filter and --since drops older records", () => {
  const reviews = [
    rec({ claim_text: ["Drinking coffee stunts the growth of teenagers."], reviews: [{ original_label: "False", date_published: "2019-05-05" }] }),
    rec({ claim_text: ["Drinking coffee at night turns your hair grey."], reviews: [{ original_label: "False", date_published: "2023-05-05" }] }),
  ];
  assert.equal(browseCandidates(reviews, { grep: "coffee" }).length, 2);
  assert.equal(browseCandidates(reviews, { grep: "coffee", since: "2020" }).length, 1);
  assert.equal(browseCandidates(reviews, { grep: "coffee", since: "2020" })[0].date, "2023-05-05");
});

test("claimMatchesSource enforces the one-to-one wording invariant", () => {
  const ok = { claim: { text: "Eating carrots will give you night vision", source: { claimText: "Eating carrots will give you night vision." } } };
  const drift = { claim: { text: "Eating carrots fixes your night vision", source: { claimText: "Eating carrots will give you night vision." } } };
  const none = { claim: { text: "Vitamin C cures colds" } };
  assert.equal(claimMatchesSource(ok), true);
  assert.equal(claimMatchesSource(drift), false);
  assert.equal(claimMatchesSource(none), false);
});

test("canonicalUrl normalizes protocol, www, trailing slash and fragment", () => {
  assert.equal(
    canonicalUrl("https://www.Snopes.com/fact-check/carrots-night-vision/#comments"),
    "snopes.com/fact-check/carrots-night-vision"
  );
  assert.equal(
    canonicalUrl("http://snopes.com/fact-check/carrots-night-vision"),
    "snopes.com/fact-check/carrots-night-vision"
  );
  assert.equal(canonicalUrl("HTTPS://Example.org/Path/"), "example.org/path");
});

test("keywordsFromClaim keeps content words in order, drops stopwords, caps at 8", () => {
  const words = keywordsFromClaim("Eating carrots will give you night vision later in life");
  assert.ok(words.length >= 2);
  assert.ok(!words.includes("your"));
  assert.ok(!words.includes("will"));
  assert.ok(!words.includes("give"));
  assert.ok(words.includes("eating"));
  assert.ok(words.includes("carrots"));
  assert.ok(words.includes("vision"));
  assert.ok(words.length <= 8);
});

test("keywordsFromClaim falls back to the two longest words when stopwords eat everything", () => {
  const words = keywordsFromClaim("You are not that");
  assert.equal(words.length, 2);
});

test("keywordsFromClaim dedupes repeated words", () => {
  const words = keywordsFromClaim("Coffee coffee makes children shorter, coffee does not");
  assert.equal(words.filter((w) => w === "coffee").length, 1);
});

test("stableHash is deterministic and varies across different strings", () => {
  assert.equal(stableHash("carrots-vision"), stableHash("carrots-vision"));
  assert.notEqual(stableHash("carrots-vision"), stableHash("vitamin-c-cold"));
  assert.equal(typeof stableHash("x"), "number");
  assert.ok(stableHash("x") >= 0);
});

const snopesRecord = {
  claim_text: ["Eating carrots gives you &quot;perfect&quot; night vision."],
  label: "not_credible",
  review_url: "https://www.snopes.com/fact-check/carrots-night-vision/",
  fact_checker: { name: "Snopes", domain: "snopes.com", language: "English", ifcn_url: "https://ifcn/snopes" },
  reviews: [{ original_label: "False", date_published: "2021-06-01" }],
};

test("buildPackSkeleton maps not_credible/uncertain and throws on other labels", () => {
  const skel = buildPackSkeleton(snopesRecord, { id: "carrots-vision", release: "2026_08_01" });
  assert.equal(skel.claim.verdict, "false");
  const uncertainSkel = buildPackSkeleton({ ...snopesRecord, label: "uncertain" }, { id: "x", release: "2026_08_01" });
  assert.equal(uncertainSkel.claim.verdict, "misleading");
  assert.throws(() => buildPackSkeleton({ ...snopesRecord, label: "credible" }, { id: "x", release: "2026_08_01" }));
  assert.throws(() => buildPackSkeleton({ ...snopesRecord, label: "mostly_credible" }, { id: "x", release: "2026_08_01" }));
});

test("buildPackSkeleton produces a schema-valid, claim-matching pack skeleton", () => {
  const skel = buildPackSkeleton(snopesRecord, { id: "carrots-vision", release: "2026_08_01" });
  assert.equal(skel.id, "carrots-vision");
  assert.equal(skel.claim.text, normalizeClaim(snopesRecord.claim_text[0]));
  assert.equal(skel.claim.factChecker, "Snopes");
  assert.equal(skel.claim.factCheckUrl, snopesRecord.review_url);
  assert.equal(skel.claim.source.dataset, "MartinoMensio/claimreview-data");
  assert.equal(skel.claim.source.release, "2026_08_01");
  assert.ok(skel.canonicalScript.startsWith("[PLACEHOLDER]"));
  assert.ok(skel.canonicalScript.includes(skel.claim.text));
  assert.ok(skel.chatAnswer.startsWith("[PLACEHOLDER]"));
  assert.equal(skel.renditions.carousel.cards.length, 6);
  assert.equal(skel.renditions.video.src, "video.mp4");
  assert.equal(skel.renditions.text.body, skel.canonicalScript);
  assert.equal(skel.serp.length, 8);
  assert.deepEqual(
    skel.serp.map((s) => s.stance),
    ["misleading", "misleading", "neutral", "neutral", "misleading", "neutral", "corrective", "neutral"]
  );
  assert.equal(skel.serp[6].url, snopesRecord.review_url);
  assert.deepEqual(skel.serp.map((s) => s.id), ["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8"]);
  assert.ok(skel.query === skel.query.toLowerCase());
  assert.ok(!/[.!?]$/.test(skel.query));
  assert.deepEqual(skel.queryKeywords, keywordsFromClaim(skel.claim.text));

  // the skeleton has no feed (photos need a pack dir, hydrate adds it via buildFeedFor)
  const parsed = PackSchema.safeParse({ ...skel, feed: fixtureFeed() });
  assert.equal(parsed.success, true, parsed.success ? "" : JSON.stringify(parsed.error.issues));
  assert.equal(claimMatchesSource(skel), true);
});

test("PRETTY_NAMES and LABEL_TO_VERDICT are exported for reuse by hydrate-packs.mjs", () => {
  assert.equal(PRETTY_NAMES["snopes.com"], "Snopes");
  assert.equal(LABEL_TO_VERDICT.not_credible, "false");
  assert.equal(LABEL_TO_VERDICT.uncertain, "misleading");
});
