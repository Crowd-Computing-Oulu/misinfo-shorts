import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { feedDir } from "./paths.mjs";
import {
  parseFillerPool,
  pickFiller,
  composeFeed,
  feedImagesOf,
  usedFillerIds,
  arrangeApart,
  hasNeighbours,
  countByCategory,
  FEED_DEFAULTS,
  FEED_MIX,
  FLEX,
  RESERVE,
} from "./feed.mjs";
import { POOL_QUOTA } from "./filler-constants.mjs";
import { seededRandom } from "./random.mjs";
import { PackSchema, FeedItemSchema } from "../../schema.ts";

const poolPath = path.join(feedDir, "filler.json");
const mediaDir = path.join(feedDir, "media");

// These two read the committed pool. They fail until build-filler.mjs has
// written the pool of 60 and its photos.
test("the committed filler pool parses and has the quota per category", () => {
  const pool = parseFillerPool(JSON.parse(readFileSync(poolPath, "utf8")));
  assert.equal(pool.length, 60);
  assert.deepEqual(countByCategory(pool), POOL_QUOTA);
});

test("every pool photo exists and no two are the same picture", () => {
  const pool = parseFillerPool(JSON.parse(readFileSync(poolPath, "utf8")));
  const hashes = new Map();
  for (const post of pool) {
    const file = path.join(mediaDir, `${post.id}.jpg`);
    let bytes;
    assert.doesNotThrow(() => (bytes = readFileSync(file)), `missing private/feed/media/${post.id}.jpg`);
    const hash = createHash("md5").update(bytes).digest("hex");
    assert.ok(!hashes.has(hash), `${post.id} is the same photo as ${hashes.get(hash)}`);
    hashes.set(hash, post.id);
  }
  assert.equal(hashes.size, pool.length);
});

// A synthetic pool of 60 with the right quota, ids f01 to f60 in quota order.
function makePool() {
  const pool = [];
  let n = 0;
  for (const [category, count] of Object.entries(POOL_QUOTA)) {
    for (let i = 0; i < count; i++) {
      n++;
      const id = `f${String(n).padStart(2, "0")}`;
      pool.push({
        id,
        category,
        author: `${category}.user${i}`,
        name: `${category} ${i}`,
        caption: `caption ${id}`,
        likes: n * 10,
        comments: n,
        age: "1h",
        width: 1080,
        height: n % 2 ? 1350 : 1080,
        source: { dataset: "kim2020", postId: String(1000000 + n), year: 2018 },
      });
    }
  }
  return pool;
}
const pool = makePool();
const byId = new Map(pool.map((p) => [p.id, p]));
const PACK_IDS = ["a-pack", "b-pack", "c-pack", "d-pack", "e-pack"];

// Builds packs in id order, each from the posts the earlier ones left.
function buildAll(ids = PACK_IDS) {
  const used = new Set();
  const feeds = {};
  for (const id of ids) {
    const posts = pickFiller(pool, id, used);
    feeds[id] = posts;
    for (const p of posts) used.add(p.id);
  }
  return { feeds, used };
}

test("the synthetic pool parses", () => {
  assert.equal(parseFillerPool(pool).length, 60);
});

test("parseFillerPool rejects a duplicate id, author, source post id, a wrong quota and a malformed entry", () => {
  const copy = () => structuredClone(pool);
  const dupId = copy();
  dupId[1].id = dupId[0].id;
  assert.throws(() => parseFillerPool(dupId), /duplicate ids: f01/);
  const dupAuthor = copy();
  dupAuthor[1].author = dupAuthor[0].author;
  assert.throws(() => parseFillerPool(dupAuthor), /duplicate authors/);
  const dupPost = copy();
  dupPost[1].source.postId = dupPost[0].source.postId;
  assert.throws(() => parseFillerPool(dupPost), /duplicate source post ids/);
  const quota = copy();
  quota[0].category = "pet";
  assert.throws(() => parseFillerPool(quota), /fashion 20 \(want 21\), pet 3 \(want 2\)/);
  assert.throws(() => parseFillerPool(copy().slice(1)), /fashion 20/);
  const badHandle = copy();
  badHandle[0].author = "Bad Handle";
  assert.throws(() => parseFillerPool(badHandle), /author/);
  const noWidth = copy();
  delete noWidth[0].width;
  assert.throws(() => parseFillerPool(noWidth), /width/);
  const badAge = copy();
  badAge[0].age = "yesterday";
  assert.throws(() => parseFillerPool(badAge), /age/);
});

test("five packs in id order give 55 distinct posts, the same mix in every feed, and leave the reserve", () => {
  const { feeds, used } = buildAll();
  assert.equal(used.size, 55);
  const flexUse = Object.fromEntries(FLEX.map((c) => [c, 0]));
  for (const [id, posts] of Object.entries(feeds)) {
    assert.equal(posts.length, FEED_DEFAULTS.posts, id);
    const counts = countByCategory(posts);
    for (const [category, n] of Object.entries(FEED_MIX)) assert.equal(counts[category], n, `${id} ${category}`);
    const flex = FLEX.filter((c) => counts[c] > 0);
    assert.equal(flex.length, 2, `${id} has two flex categories`);
    assert.ok(flex.every((c) => counts[c] === 1), `${id} has one post per flex category`);
    for (const c of flex) flexUse[c]++;
    assert.ok(!hasNeighbours(posts), `${id} has two neighbours of one category`);
  }
  assert.deepEqual(flexUse, { beauty: 3, interior: 3, fitness: 2, pet: 2 });
  const unused = pool.filter((p) => !used.has(p.id));
  assert.deepEqual(countByCategory(unused), { ...countByCategory([]), ...RESERVE });
});

test("pickFiller is stable for the same pack id and used set, and differs between packs", () => {
  const a1 = pickFiller(pool, "charlie-demo").map((p) => p.id);
  const a2 = pickFiller(pool, "charlie-demo").map((p) => p.id);
  const b = pickFiller(pool, "delta-demo").map((p) => p.id);
  assert.deepEqual(a1, a2);
  assert.notDeepEqual(a1, b);
  assert.equal(new Set(a1).size, 11);
});

test("a sixth pack throws because only the reserve is left", () => {
  const { used } = buildAll();
  assert.throws(
    () => pickFiller(pool, "f-pack", used),
    /^Error: filler pool is too small for f-pack, fashion has 1 unused, grow the pool$/
  );
});

test("rebuilding the third pack with the other four as used gives a valid feed that touches none of theirs", () => {
  const { feeds } = buildAll();
  const others = new Set(
    PACK_IDS.filter((id) => id !== "c-pack").flatMap((id) => feeds[id].map((p) => p.id))
  );
  const rebuilt = pickFiller(pool, "c-pack", others);
  assert.equal(rebuilt.length, 11);
  assert.ok(rebuilt.every((p) => !others.has(p.id)));
  const counts = countByCategory(rebuilt);
  for (const [category, n] of Object.entries(FEED_MIX)) assert.equal(counts[category], n);
  assert.equal(FLEX.reduce((s, c) => s + counts[c], 0), 2);
  assert.ok(!hasNeighbours(rebuilt));
  // the reserve is a count per category, and the rebuild still leaves it free
  const taken = new Set([...others, ...rebuilt.map((p) => p.id)]);
  const unused = pool.filter((p) => !taken.has(p.id));
  assert.deepEqual(countByCategory(unused), { ...countByCategory([]), ...RESERVE });
});

test("a flex shortage names the flex categories", () => {
  const used = new Set(pool.filter((p) => FLEX.includes(p.category) && p.id !== "f60").map((p) => p.id));
  assert.throws(() => pickFiller(pool, "x", used), /beauty\/interior\/fitness\/pet has 1 unused/);
});

test("arrangeApart places the posts apart without shuffles too, and leaves an impossible set as is", () => {
  const posts = [
    ...Array.from({ length: 4 }, (_, i) => ({ id: `a${i}`, category: "fashion" })),
    ...Array.from({ length: 3 }, (_, i) => ({ id: `b${i}`, category: "other" })),
    { id: "c", category: "food" },
  ];
  const placed = arrangeApart(posts, seededRandom(1), { tries: 0 });
  assert.equal(placed.length, posts.length);
  assert.deepEqual(new Set(placed.map((p) => p.id)), new Set(posts.map((p) => p.id)));
  assert.ok(!hasNeighbours(placed));
  const impossible = [...posts, { id: "a4", category: "fashion" }, { id: "a5", category: "fashion" }, { id: "a6", category: "fashion" }];
  assert.equal(arrangeApart(impossible, seededRandom(1), { tries: 0 }).length, impossible.length);
});

test("usedFillerIds reads pool ids from the other packs' feeds and skips the named pack", () => {
  const packs = [
    { id: "a", feed: composeFeed([byId.get("f01"), byId.get("f02")], { unitAt: 2 }) },
    { id: "b", feed: composeFeed([byId.get("f03")], { unitAt: 1 }) },
    { id: "old", feed: [{ id: "p1", kind: "post", image: "feed/123.jpg" }, { id: "unit", kind: "unit" }] },
    { id: "nofeed" },
  ];
  assert.deepEqual([...usedFillerIds(packs, "b")].sort(), ["123", "f01", "f02"]);
});

test("composeFeed puts the unit at the requested rank, ids posts in pick order, and carries the photo size", () => {
  const feed = composeFeed(pool.slice(0, 5), { unitAt: 3 });
  assert.equal(feed.length, 6);
  assert.deepEqual(feed.map((i) => i.kind), ["post", "post", "unit", "post", "post", "post"]);
  assert.deepEqual(feed.map((i) => i.id), ["p1", "p2", "unit", "p3", "p4", "p5"]);
  assert.equal(feed[0].image, "feed/f01.jpg");
  assert.equal(feed[0].width, 1080);
  assert.equal(feed[0].height, 1350);
  assert.equal(feed[0].author, pool[0].author);
  assert.equal(feed[0].stance, "filler");
  assert.deepEqual(feed[2], { id: "unit", kind: "unit" });
  for (const field of ["category", "source", "seed"]) assert.ok(!(field in feed[0]), `${field} is a pool field, not a pack field`);
});

test("composeFeed accepts the unit first or last and rejects ranks outside the array", () => {
  assert.equal(composeFeed(pool.slice(0, 2), { unitAt: 1 })[0].kind, "unit");
  assert.equal(composeFeed(pool.slice(0, 2), { unitAt: 3 })[2].kind, "unit");
  assert.throws(() => composeFeed(pool.slice(0, 2), { unitAt: 0 }), /1\.\.3/);
  assert.throws(() => composeFeed(pool.slice(0, 2), { unitAt: 4 }), /1\.\.3/);
});

test("the defaults give a 12 item feed with the unit at rank 6, and feedImagesOf lists the post images", () => {
  const feed = composeFeed(pickFiller(pool, "x"), { unitAt: FEED_DEFAULTS.unitAt });
  assert.equal(feed.length, 12);
  assert.equal(feed[5].kind, "unit");
  assert.equal(feedImagesOf(feed).length, 11);
  assert.ok(feedImagesOf(feed).every((p) => /^feed\/f\d{2}\.jpg$/.test(p)));
});

const validPack = () => ({
  id: "x",
  claim: { text: "c", verdict: "false", factChecker: "F", factCheckUrl: "https://x.test/f" },
  canonicalScript: "s",
  query: "q",
  queryKeywords: ["a", "b"],
  renditions: {
    video: { src: "video.mp4", poster: "poster.svg", durationS: 10 },
    carousel: { cards: ["1", "2", "3", "4", "5"] },
    infographic: { src: "i.svg" },
    text: { body: "b" },
  },
  serp: Array.from({ length: 6 }, (_, i) => ({ id: `r${i + 1}`, title: "t", url: "https://a.test", snippet: "s", stance: "neutral" })),
  chatAnswer: "a",
  feed: composeFeed(pool.slice(0, 8), { unitAt: 4 }),
});

test("PackSchema requires feed with at least 8 items and an id on every serp result", () => {
  assert.ok(PackSchema.safeParse(validPack()).success);
  const noFeed = validPack();
  delete noFeed.feed;
  assert.ok(!PackSchema.safeParse(noFeed).success);
  const short = { ...validPack(), feed: composeFeed(pool.slice(0, 3), { unitAt: 1 }) };
  assert.ok(!PackSchema.safeParse(short).success);
  const noSerpId = validPack();
  delete noSerpId.serp[0].id;
  assert.ok(!PackSchema.safeParse(noSerpId).success);
});

test("FeedItemSchema discriminates on kind, limits stance, and requires the photo size", () => {
  assert.ok(FeedItemSchema.safeParse({ id: "unit", kind: "unit" }).success);
  assert.ok(!FeedItemSchema.safeParse({ id: "u2", kind: "unit" }).success, "the unit's id is fixed");
  const post = composeFeed(pool.slice(0, 1), { unitAt: 2 })[0];
  assert.ok(FeedItemSchema.safeParse(post).success);
  assert.ok(FeedItemSchema.safeParse({ ...post, stance: "misleading" }).success, "reserved stances parse");
  assert.ok(!FeedItemSchema.safeParse({ ...post, stance: "spam" }).success);
  assert.ok(!FeedItemSchema.safeParse({ ...post, likes: -1 }).success);
  assert.ok(!FeedItemSchema.safeParse({ ...post, id: "P 1" }).success);
  const { width, ...noWidth } = post;
  assert.ok(width > 0);
  assert.ok(!FeedItemSchema.safeParse(noWidth).success, "a post without width is rejected");
  assert.ok(!FeedItemSchema.safeParse({ ...post, height: 0 }).success);
  assert.ok(!FeedItemSchema.safeParse({ ...post, height: 1.5 }).success);
});
