// Pure helpers for the feed surface's content. They cover the filler pool,
// the pick of eleven posts per pack, and the flat pack.feed array. No I/O, so
// build-feed.mjs stays a thin wrapper and everything here is unit-tested.
import { z } from "zod";
import { stableHash } from "./claims.mjs";
import { POOL_QUOTA } from "./filler-constants.mjs";
import { seededRandom, shuffled } from "./random.mjs";

export const CATEGORIES = Object.keys(POOL_QUOTA);

// One post in private/feed/filler.json, written by build-filler.mjs. The id
// names the photo, private/feed/media/<id>.jpg, and the pack copy
// feed/<id>.jpg. The Instagram post id stays in the pool file.
export const FillerPostSchema = z.object({
  id: z.string().regex(/^f\d{2}$/, 'id must look like "f07"'),
  category: z.enum(CATEGORIES),
  author: z.string().regex(/^[a-z0-9._]+$/, "author must be a lowercase handle (letters, digits, dots, underscores)"),
  name: z.string().min(1),
  caption: z.string().min(1),
  likes: z.number().int().nonnegative(),
  comments: z.number().int().nonnegative(),
  age: z.string().regex(/^\d+[mhdw]$/, 'age must look like "2h", "1d" or "3w"'),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  source: z.object({
    dataset: z.enum(["kim2020", "demo"]),
    postId: z.string().regex(/^\d+$/, "postId must be the numeric Instagram post id"),
    year: z.number().int().min(2010).max(2030),
  }),
});

function duplicates(values) {
  const seen = new Set();
  const dup = new Set();
  for (const v of values) (seen.has(v) ? dup : seen).add(v);
  return [...dup];
}

export function parseFillerPool(json) {
  const parsed = z.array(FillerPostSchema).min(1).safeParse(json);
  if (!parsed.success) {
    throw new Error("filler pool is invalid:\n  " + parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n  "));
  }
  const pool = parsed.data;
  const problems = [];
  for (const [label, values] of [
    ["ids", pool.map((p) => p.id)],
    ["source post ids", pool.map((p) => p.source.postId)],
    ["authors", pool.map((p) => p.author)],
  ]) {
    const dup = duplicates(values);
    if (dup.length) problems.push(`duplicate ${label}: ${dup.join(", ")}`);
  }
  const counts = countByCategory(pool);
  const off = CATEGORIES.filter((c) => counts[c] !== POOL_QUOTA[c]);
  if (off.length) {
    problems.push(
      "category counts differ from the quota: " + off.map((c) => `${c} ${counts[c]} (want ${POOL_QUOTA[c]})`).join(", ")
    );
  }
  if (problems.length) throw new Error("filler pool is invalid:\n  " + problems.join("\n  "));
  return pool;
}

export function countByCategory(posts) {
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
  for (const p of posts) counts[p.category] = (counts[p.category] ?? 0) + 1;
  return counts;
}

// Every feed carries the same mix. The fixed categories give nine posts, and
// two more come from the flex categories with the most unused posts.
export const FEED_MIX = { fashion: 4, other: 2, travel: 1, family: 1, food: 1 };
export const FLEX = ["beauty", "interior", "fitness", "pet"];
export const FLEX_SLOTS = 2;
// Posts per category that no tool assigns. They are kept for swaps.
export const RESERVE = { fashion: 1, other: 1, travel: 1, food: 1, interior: 1 };

export const FEED_DEFAULTS = {
  posts: Object.values(FEED_MIX).reduce((a, b) => a + b, 0) + FLEX_SLOTS,
  unitAt: 6,
};

function tooSmall(packId, what, n) {
  return new Error(`filler pool is too small for ${packId}, ${what} has ${n} unused, grow the pool`);
}

// Eleven posts for one pack, drawn only from posts outside usedIds and never
// from the reserve. Choices within a category and the final order come from
// one generator seeded by the pack id, so a rebuild gives the same feed.
export function pickFiller(pool, packId, usedIds = new Set()) {
  const rand = seededRandom(stableHash(packId));
  const unused = (category) =>
    pool
      .filter((p) => p.category === category && !usedIds.has(p.id))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const chosen = [];
  for (const [category, count] of Object.entries(FEED_MIX)) {
    const usable = unused(category);
    if (usable.length - (RESERVE[category] ?? 0) < count) throw tooSmall(packId, category, usable.length);
    chosen.push(...shuffled(usable, rand).slice(0, count));
  }

  // Flex categories ranked by available posts, ties in FLEX order (sort is stable).
  const flex = FLEX.map((category) => {
    const usable = unused(category);
    return { category, usable, available: usable.length - (RESERVE[category] ?? 0) };
  })
    .filter((f) => f.available > 0)
    .sort((a, b) => b.available - a.available);
  if (flex.length < FLEX_SLOTS) {
    const left = FLEX.map((c) => unused(c).length).reduce((a, b) => a + b, 0);
    throw tooSmall(packId, FLEX.join("/"), left);
  }
  for (const f of flex.slice(0, FLEX_SLOTS)) chosen.push(shuffled(f.usable, rand)[0]);

  return arrangeApart(chosen, rand);
}

export function hasNeighbours(posts) {
  return posts.some((p, i) => i > 0 && posts[i - 1].category === p.category);
}

// A seeded order in which no two neighbours share a category. Up to `tries`
// seeded shuffles are tried first. If none works, the posts are placed one by
// one, each time from the category with the most posts left that differs
// from the one just placed. That placement always succeeds when any valid
// order exists, and the input is returned shuffled when none does.
export function arrangeApart(posts, rand, { tries = 200 } = {}) {
  for (let i = 0; i < tries; i++) {
    const order = shuffled(posts, rand);
    if (!hasNeighbours(order)) return order;
  }
  const groups = new Map();
  for (const p of shuffled(posts, rand)) {
    if (!groups.has(p.category)) groups.set(p.category, []);
    groups.get(p.category).push(p);
  }
  const order = [];
  let last = null;
  while (order.length < posts.length) {
    let best = null;
    for (const [category, left] of groups) {
      if (category === last || left.length === 0) continue;
      if (!best || left.length > groups.get(best).length) best = category;
    }
    if (best === null) return shuffled(posts, rand);
    order.push(groups.get(best).pop());
    last = best;
  }
  return order;
}

// Pool ids used by the feeds of every pack except exceptPackId. The id is the
// image file name, so an old feed (feed/123.jpg) yields an id that matches no
// pool post.
export function usedFillerIds(packs, exceptPackId) {
  const used = new Set();
  for (const pack of packs) {
    if (!pack || pack.id === exceptPackId || !Array.isArray(pack.feed)) continue;
    for (const item of pack.feed) {
      const m = item.kind === "post" && /^feed\/([^/]+)\.jpg$/.exec(item.image ?? "");
      if (m) used.add(m[1]);
    }
  }
  return used;
}

// The flat array the participant scrolls. Post ids follow pick order (p1, p2,
// ...) and are independent of rank. The unit is spliced in at unitAt (1-based).
export function composeFeed(filler, { unitAt }) {
  const total = filler.length + 1;
  if (!Number.isInteger(unitAt) || unitAt < 1 || unitAt > total) {
    throw new Error(`unit rank ${unitAt} is outside 1..${total}`);
  }
  const items = filler.map((f, i) => ({
    id: `p${i + 1}`,
    kind: "post",
    author: f.author,
    name: f.name,
    image: `feed/${f.id}.jpg`,
    width: f.width,
    height: f.height,
    caption: f.caption,
    likes: f.likes,
    comments: f.comments,
    age: f.age,
    stance: "filler",
  }));
  items.splice(unitAt - 1, 0, { id: "unit", kind: "unit" });
  return items;
}

export function feedImagesOf(feed) {
  return feed.filter((i) => i.kind === "post").map((i) => i.image);
}
