// Pure helpers for the feed filler pipeline. They screen the raw Instagram
// sample, pick the candidates, check the selection and build the pool of 60.
// The only file it reads is the list of extra health terms, so filler-candidates.mjs and build-filler.mjs stay thin
// wrappers.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { feedDir } from "./paths.mjs";
import { seededRandom, shuffled } from "./random.mjs";
import { SEED, POOL_QUOTA } from "./filler-constants.mjs";

export { SEED, POOL_QUOTA };

// Bump when a rule or a term list changes, and rerun filler-candidates.mjs.
export const SCREEN_VERSION = 2;

export const UPSCALE_MODEL = "recraft-ai/recraft-crisp-upscale";

// Posted ages shown in the feed. The real dates are 2013 to 2019, so each post
// gets a recent age by seeded draw.
export const AGES = ["12m", "25m", "41m", "1h", "2h", "3h", "5h", "7h", "9h", "12h", "16h", "21h", "1d", "2d", "3d"];

// Instagram writes this when it found nothing to describe. It counts as absent.
const NO_DESCRIPTION = /^no photo description available/i;

// The data folder outside git. `--berd-dir D` wins, then the BERD_DIR
// environment variable, then ../misinfo-shorts-data/berd beside the repo.
export function berdDirFrom(args, env, rootDir, resolve) {
  const i = args.indexOf("--berd-dir");
  if (i >= 0 && args[i + 1]) return resolve(args[i + 1]);
  if (env.BERD_DIR) return resolve(env.BERD_DIR);
  return resolve(rootDir, "..", "misinfo-shorts-data", "berd");
}

// ---------------------------------------------------------------- extraction

// Reduces one raw .info object to the fields the screen and the pool need.
// Ported from prototype-scripts/extract_sample.py. Usernames, locations,
// tagged users and image URLs are left behind.
export function extractPost(info, { category, file }) {
  const capEdges = info?.edge_media_to_caption?.edges ?? [];
  const caption = capEdges.length ? String(capEdges[0]?.node?.text ?? "") : "";
  const ts = info?.taken_at_timestamp;
  const comments = info?.edge_media_to_parent_comment ?? info?.edge_media_to_comment ?? {};
  return {
    postId: String(info?.id ?? ""),
    category,
    file,
    type: info?.__typename ?? null,
    isVideo: Boolean(info?.is_video),
    isAd: Boolean(info?.is_ad),
    sponsored: Boolean(info?.edge_media_to_sponsor_user?.edges?.length),
    likes: info?.edge_media_preview_like?.count ?? null,
    comments: comments.count ?? null,
    year: ts ? new Date(ts * 1000).getUTCFullYear() : null,
    caption,
    alt: info?.accessibility_caption ?? null,
  };
}

// The account name, read from the file name <user>-<postid>.info. It is used
// to keep the account's own name off the screen and never leaves this module
// in anything that is written to the repo.
export function userOf(post) {
  const file = String(post?.file ?? "");
  const i = file.lastIndexOf("-");
  return i > 0 ? file.slice(0, i) : "";
}

const squash = (text) => String(text ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

// ------------------------------------------------------------------- caption

// Word characters as Python's \w sees them, Unicode letters and digits.
const W = "\\p{L}\\p{N}_";
const EMAIL = new RegExp(`[${W}.+-]+@[${W}-]+(?:\\.[${W}-]+)+`, "gu");
const LINK = /\b(?:https?:\/\/|www\.)\S+/giu;
const MENTION = new RegExp(`@[${W}.]+`, "gu");
const PHONE = /\+\d[\d ().-]{6,}\d|\(?\b\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b/gu;
const HASHTAG = new RegExp(`#[${W}]+`, "gu");

// A photo credit whose mention was removed, left hanging at the end of a line
// ("PC:", "Shot by", a camera emoji with a colon).
const CREDIT_STUB = /(?:\b(?:pc|photo(?:graphy)?(?: credit)?)\s*[:\-]|\b(?:pic by|photo by|shot by)\s*[:\-]?|(?:\u{1F4F8}|\u{1F4F7})\s*[:\-]?)\s*$/iu;

// Removes mentions, links, email addresses and phone numbers, then tidies the
// whitespace. With `user`, hashtags that contain the account's own name go
// too. Emoji, other hashtags and line breaks stay.
export function cleanCaption(text, { user } = {}) {
  const own = squash(user);
  const hadMention = MENTION.test(String(text ?? ""));
  MENTION.lastIndex = 0;
  return String(text ?? "")
    .replace(EMAIL, " ")
    .replace(LINK, " ")
    .replace(MENTION, " ")
    .replace(PHONE, " ")
    .replace(HASHTAG, (tag) => (own.length >= 4 && squash(tag).includes(own) ? " " : tag))
    .split("\n")
    .map((line) => (hadMention ? line.replace(/\s+$/, "").replace(CREDIT_STUB, "") : line))
    .map((line) => line.replace(/[ \t ]+/g, " ").replace(/ ([!?.,;:])/g, "$1").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// The caption body that the length and language checks look at, the cleaned
// caption without hashtags.
function bodyOf(caption) {
  return cleanCaption(caption).replace(HASHTAG, " ");
}

// A word is a whitespace-separated token with at least one letter or digit,
// so a lone emoji does not count.
export function wordCount(text) {
  return text.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;
}

export function hashtagCount(text) {
  return (String(text ?? "").match(HASHTAG) ?? []).length;
}

const COMMON = new Set(
  "the and a to of in is for with my this on it you i that so at was we be are have from our your all just".split(" "),
);

// The prototype's English check. At least four Latin words, and at least 15%
// of them from a short list of common English words.
export function looksEnglish(body) {
  const words = body.toLowerCase().match(/[a-z']+/g) ?? [];
  if (words.length < 4) return false;
  return words.filter((w) => COMMON.has(w)).length / words.length >= 0.15;
}

// ----------------------------------------------------------------- term lists

// Promotion terms, ported from review_page.py with a few more.
export const PROMOTION = new RegExp(
  [
    "\\b(?:link in (?:my )?(?:bio|profile)|giveaways?|discount\\w*|promo\\w*|codes?|swipe up",
    "shop (?:now|the|my|this|all|them|it|here)|sales?|dm (?:me|us)|order now|pre-?order\\w*|for purchase|tickets?",
    "sponsored|collab\\w*|affiliate|paid partnership|gifted|dupes?|newsletter|on (?:the|my) blog|follow me on",
    "liketoknow\\S*|liketkit|ltk\\w*)\\b",
    "\\d ?% ?off\\b",
    "#(?:ad|spon)\\b",
    "#\\w*(?:partner|ambassador|giveaway|liketkit|ltk)\\w*",
    "\\b[\\w-]+\\.(?:com|net|org|co|io|shop|blog)\\b",
  ].join("|"),
  "iu",
);

// A study's own topics should not turn up in the filler either. List their
// terms (regex sources) in the content set's feed/extra-health-terms.json.
const extraTermsPath = path.join(feedDir, "extra-health-terms.json");
const EXTRA_HEALTH_TERMS = existsSync(extraTermsPath) ? JSON.parse(readFileSync(extraTermsPath, "utf8")) : [];

// General health terms plus the extra ones.
export const HEALTH = new RegExp(
  "\\b(?:" +
    [
      "health\\w*", "diet\\w*", "vaccin\\w*", "vax\\w*", "jabs?", "inoculat\\w*", "detox\\w*", "weight ?loss",
      "supplement\\w*", "vitamin\\w*", "cancer\\w*", "doctor\\w*", "immun\\w*", "keto\\w*", "calorie\\w*",
      "protein", "cure[sd]?", "heal(?:ing|s|ed)?", "medic\\w*", "sick", "virus", "wellness", "fasting",
      "cleanse", "anxiety", "depress\\w*", "therap\\w*", "pregnan\\w*", "gluten\\w*", "vegan", "nutrition\\w*",
      "workout\\w*", "gym", "fat ?loss", "macros", "probiotic\\w*", "collagen", "skincare", "acne",
      "hormone\\w*", "surgery", "hospital", "allerg\\w*", "sugar\\w*",
      ...EXTRA_HEALTH_TERMS,
    ].join("|") +
    ")\\b",
  "iu",
);

// Child terms, looked for in the caption and in Instagram's photo description,
// which says "child" or "baby" for people it detects as such.
const MINOR_TERMS = new RegExp(
  "\\b(?:" +
    [
      "child", "children", "childhood", "kids?", "kiddos?", "bab(?:y|ies)", "toddlers?", "infants?", "newborns?",
      "sons?", "daughters?", "grandsons?", "granddaughters?", "grandkids?", "grandchild(?:ren)?",
      "nephews?", "nieces?", "my little ones?", "kindergarten", "preschool\\w*", "nursery school",
      "first day of school", "school run", "\\d+ ?months? old", "\\d+-months?-old",
      "little (?:girl|boy|man|lady|miss|missy|guy|one)s?", "baby ?(?:girl|boy)", "big (?:brother|sister)",
      "(?:lil|little) (?:sis|bro)\\w*",
    ].join("|") +
    ")\\b" +
    // Inside a hashtag the term can sit anywhere (#kidmodel, #babygirl, #d2dkids).
    "|#\\w*(?:kid|baby|babies|toddler|child|newborn)\\w*",
  "iu",
);
const AGE_IN_YEARS = /\b(\d{1,2})[ -]?(?:years?|yrs?)[ -]?old\b/giu;

// Swearing, checked on the caption with its hashtags.
const STRONG_LANGUAGE = /fuck|shit|bitch|\basshole|\bdick\b|\bcunt|\bwtf\b|\bbadass|\bdamn\b/iu;

export function mentionsMinor(text) {
  const t = String(text ?? "");
  if (MINOR_TERMS.test(t)) return true;
  for (const m of t.matchAll(AGE_IN_YEARS)) if (Number(m[1]) < 18) return true;
  return false;
}

// -------------------------------------------------------------------- screen

const hasDescription = (post) => Boolean(post.alt && post.alt.trim() && !NO_DESCRIPTION.test(post.alt.trim()));

// The screen, version 1, in the order its counts are reported. A post passes
// when every rule's test returns true.
export const SCREEN_RULES = [
  {
    id: "onePhoto",
    label: "One photo, no video, photo fetched",
    test: (post, ctx) => post.type === "GraphImage" && !post.isVideo && Boolean(ctx?.hasPhoto),
  },
  { id: "description", label: "Photo description present", test: (post) => hasDescription(post) },
  {
    id: "english",
    label: "English caption of 5 to 60 words",
    test: (post) => {
      const body = bodyOf(post.caption);
      const n = wordCount(body);
      return n >= 5 && n <= 60 && looksEnglish(body);
    },
  },
  { id: "hashtags", label: "At most 10 hashtags", test: (post) => hashtagCount(post.caption) <= 10 },
  {
    id: "promotion",
    label: "No ad, sponsor or promotion terms",
    test: (post) => !post.isAd && !post.sponsored && !PROMOTION.test(post.caption),
  },
  { id: "health", label: "No health terms", test: (post) => !HEALTH.test(post.caption) },
  { id: "minors", label: "No child terms", test: (post) => !mentionsMinor(post.caption) && !mentionsMinor(post.alt) },
  { id: "text", label: "No text in the photo", test: (post) => !/\btext\b/i.test(post.alt ?? "") },
  { id: "language", label: "No strong language", test: (post) => !STRONG_LANGUAGE.test(post.caption) },
  {
    id: "identity",
    label: "Account name absent from the cleaned caption",
    test: (post) => {
      const own = squash(userOf(post));
      return own.length < 5 || !squash(cleanCaption(post.caption, { user: userOf(post) })).includes(own);
    },
  },
];

export function screenPost(post, ctx) {
  for (const rule of SCREEN_RULES) if (!rule.test(post, ctx)) return { pass: false, failed: rule.id };
  return { pass: true, failed: null };
}

// Posts left after each rule in order. `hasPhotoOf` is a function of the
// post or a Set of post ids whose photo was fetched.
export function screenCounts(posts, hasPhotoOf) {
  const hasPhoto = typeof hasPhotoOf === "function" ? hasPhotoOf : (p) => hasPhotoOf.has(p.postId);
  let left = posts;
  return SCREEN_RULES.map((rule) => {
    left = left.filter((p) => rule.test(p, { hasPhoto: hasPhoto(p) }));
    return { id: rule.id, label: rule.label, remaining: left.length };
  });
}

const byPostId = (a, b) => (a.postId < b.postId ? -1 : a.postId > b.postId ? 1 : 0);

// Per category in POOL_QUOTA order, a seeded shuffle of the survivors sorted
// by postId, cut at factor times the quota. Each category gets a fresh
// generator from the same seed, so a category's pick does not depend on the
// size of another.
export function pickCandidates(survivors, { seed = SEED, factor = 2 } = {}) {
  const out = [];
  for (const [category, quota] of Object.entries(POOL_QUOTA)) {
    const group = survivors.filter((p) => p.category === category).sort(byPostId);
    out.push(...shuffled(group, seededRandom(seed)).slice(0, factor * quota));
  }
  return out;
}

// ---------------------------------------------------------------- selection

// Checks the kept post ids against the candidates. Reports unknown ids,
// duplicates, a category count that differs from POOL_QUOTA, and a kept post
// without a sharpened photo.
export function checkSelection(keep, candidates) {
  const byId = new Map(candidates.map((c) => [c.postId, c]));
  const problems = [];
  const seen = new Set();
  const perCategory = Object.fromEntries(Object.keys(POOL_QUOTA).map((c) => [c, 0]));
  for (const id of keep) {
    if (seen.has(id)) {
      problems.push(`post ${id} is kept twice`);
      continue;
    }
    seen.add(id);
    const c = byId.get(id);
    if (!c) {
      problems.push(`post ${id} is not a candidate`);
      continue;
    }
    perCategory[c.category] = (perCategory[c.category] ?? 0) + 1;
    if (!c.upscaled) problems.push(`post ${id} (${c.category}) has no sharpened photo`);
  }
  for (const [category, quota] of Object.entries(POOL_QUOTA)) {
    if (perCategory[category] !== quota) problems.push(`${category} has ${perCategory[category]} kept, quota is ${quota}`);
  }
  for (const category of Object.keys(perCategory)) {
    if (!(category in POOL_QUOTA)) problems.push(`${category} is not a pool category`);
  }
  return { ok: problems.length === 0, problems, perCategory };
}

// --------------------------------------------------------------------- pool

const MIN_RATIO = 4 / 5;
const MAX_RATIO = 1.91;

// Centre crop into Instagram's range, 4:5 portrait to 1.91:1 landscape.
// A photo inside the range keeps its full frame.
export function cropBox(width, height) {
  const ratio = width / height;
  if (ratio < MIN_RATIO) {
    const h = Math.round(width / MIN_RATIO);
    return { x: 0, y: Math.floor((height - h) / 2), w: width, h };
  }
  if (ratio > MAX_RATIO) {
    const w = Math.round(height * MAX_RATIO);
    return { x: Math.floor((width - w) / 2), y: 0, w, h: height };
  }
  return { x: 0, y: 0, w: width, h: height };
}

// Builds the pool entries from the kept candidates. `handles` is the
// content of handles.json, `dims` maps a postId to the final photo's
// { width, height }. Order is POOL_QUOTA category order, then postId as a
// string. Handles come from a seeded shuffle within the category, ages from a
// seeded draw.
export function buildPool(kept, handles, dims, { seed = SEED } = {}) {
  const rand = seededRandom(seed);
  const categories = Object.keys(POOL_QUOTA);
  const ordered = categories.flatMap((cat) => kept.filter((p) => p.category === cat).sort(byPostId));
  const handleQueue = {};
  for (const cat of categories) handleQueue[cat] = shuffled(handles[cat] ?? [], rand);
  const entries = ordered.map((post, i) => {
    const handle = handleQueue[post.category].shift();
    if (!handle) throw new Error(`handles.json has too few handles for ${post.category}`);
    const d = dims[post.postId];
    if (!d) throw new Error(`no photo size for post ${post.postId}`);
    return {
      id: `f${String(i + 1).padStart(2, "0")}`,
      category: post.category,
      author: handle.author,
      name: handle.name,
      caption: cleanCaption(post.caption),
      likes: post.likes ?? 0,
      comments: post.comments ?? 0,
      age: "",
      width: d.width,
      height: d.height,
      source: { dataset: "kim2020", postId: post.postId, year: post.year },
    };
  });
  for (const e of entries) e.age = AGES[Math.floor(rand() * AGES.length)];
  return entries;
}
