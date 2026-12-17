import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { feedDir } from "./paths.mjs";
import {
  SCREEN_VERSION,
  SEED,
  POOL_QUOTA,
  UPSCALE_MODEL,
  AGES,
  extractPost,
  SCREEN_RULES,
  screenPost,
  screenCounts,
  cleanCaption,
  pickCandidates,
  checkSelection,
  cropBox,
  buildPool,
} from "./filler.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const handlesPath = path.join(feedDir, "handles.json");

const CAPTION = "We spent the whole afternoon at the lake and it was lovely";

// A post that passes every rule. Each test changes one field.
function post(over = {}) {
  return {
    postId: "1000",
    category: "travel",
    file: "someone-1000.info",
    type: "GraphImage",
    isVideo: false,
    isAd: false,
    sponsored: false,
    likes: 120,
    comments: 4,
    year: 2018,
    caption: CAPTION,
    alt: "Image may contain: sky, outdoor and water",
    ...over,
  };
}
const ok = { hasPhoto: true };
const failsOn = (p, ctx = ok) => screenPost(p, ctx).failed;

test("constants", () => {
  assert.equal(SCREEN_VERSION, 2);
  assert.equal(SEED, 20261203);
  assert.equal(UPSCALE_MODEL, "recraft-ai/recraft-crisp-upscale");
  assert.deepEqual(Object.keys(POOL_QUOTA), ["fashion", "other", "travel", "food", "family", "interior", "beauty", "fitness", "pet"]);
  assert.equal(Object.values(POOL_QUOTA).reduce((a, b) => a + b, 0), 60);
  assert.deepEqual(
    SCREEN_RULES.map((r) => r.id),
    ["onePhoto", "description", "english", "hashtags", "promotion", "health", "minors", "text", "language", "identity"],
  );
});

test("the base post passes the screen", () => {
  assert.deepEqual(screenPost(post(), ok), { pass: true, failed: null });
});

test("extractPost reads the raw Instagram fields", () => {
  const info = {
    id: "1745223065787018565",
    __typename: "GraphImage",
    is_video: false,
    is_ad: false,
    edge_media_to_sponsor_user: { edges: [{ node: {} }] },
    edge_media_preview_like: { count: 446 },
    edge_media_to_parent_comment: { count: 9 },
    taken_at_timestamp: 1525000000,
    edge_media_to_caption: { edges: [{ node: { text: "Hello there" } }] },
    accessibility_caption: "Image may contain: sky",
    owner: { username: "someone" },
  };
  const p = extractPost(info, { category: "travel", file: "someone-1745223065787018565.info" });
  assert.deepEqual(p, {
    postId: "1745223065787018565",
    category: "travel",
    file: "someone-1745223065787018565.info",
    type: "GraphImage",
    isVideo: false,
    isAd: false,
    sponsored: true,
    likes: 446,
    comments: 9,
    year: 2018,
    caption: "Hello there",
    alt: "Image may contain: sky",
  });
  const bare = extractPost({ id: 5 }, { category: "pet", file: "x" });
  assert.equal(bare.caption, "");
  assert.equal(bare.alt, null);
  assert.equal(bare.year, null);
});

test("onePhoto", () => {
  assert.equal(failsOn(post({ type: "GraphSidecar" })), "onePhoto");
  assert.equal(failsOn(post({ type: "GraphVideo", isVideo: true })), "onePhoto");
  assert.equal(failsOn(post(), { hasPhoto: false }), "onePhoto");
  assert.equal(failsOn(post()), null);
});

test("description", () => {
  assert.equal(failsOn(post({ alt: null })), "description");
  assert.equal(failsOn(post({ alt: "No photo description available." })), "description");
  assert.equal(failsOn(post({ alt: "Image may contain: food" })), null);
});

test("english", () => {
  assert.equal(failsOn(post({ caption: "Heute war ein wunderschöner Tag am See mit meinen Freunden" })), "english");
  assert.equal(failsOn(post({ caption: "the lake was lovely" })), "english");
  assert.equal(failsOn(post({ caption: "@anna.b @tom_k https://x.co/1" })), "english");
  assert.equal(failsOn(post({ caption: Array(61).fill("the lake").join(" ") })), "english");
  assert.equal(failsOn(post({ caption: "the lake was really lovely" })), null);
});

test("hashtags", () => {
  const tags = (n) => Array.from({ length: n }, (_, i) => `#tag${i}`).join(" ");
  assert.equal(failsOn(post({ caption: `${CAPTION} ${tags(11)}` })), "hashtags");
  assert.equal(failsOn(post({ caption: `${CAPTION} ${tags(10)}` })), null);
});

test("promotion", () => {
  assert.equal(failsOn(post({ isAd: true })), "promotion");
  assert.equal(failsOn(post({ sponsored: true })), "promotion");
  assert.equal(failsOn(post({ caption: `${CAPTION}, link in bio` })), "promotion");
  assert.equal(failsOn(post({ caption: `${CAPTION} and everything is 20% off` })), "promotion");
  assert.equal(failsOn(post({ caption: `${CAPTION} and we stayed for sunset` })), null);
  // Added in screen version 2.
  for (const plug of ["shop my looks on the app", "#liketkit", "#LTKunder50", "find it at MyLittleBlog.com", "recipe on the blog now", "link in profile", "#brandpartner", "great dupes for these boots"]) {
    assert.equal(failsOn(post({ caption: `${CAPTION} ${plug}` })), "promotion", plug);
  }
  assert.equal(failsOn(post({ caption: `${CAPTION} outside the antiques shop` })), null);
});

test("health", () => {
  for (const word of ["vaccine", "vitamins", "workout"]) {
    assert.equal(failsOn(post({ caption: `${CAPTION} with ${word} on my mind` })), "health", word);
  }
  assert.equal(failsOn(post({ caption: `${CAPTION} and the flu jab` })), "health");
  assert.equal(failsOn(post({ caption: `${CAPTION} with a good book` })), null);
});

test("minors", () => {
  assert.equal(failsOn(post({ caption: `${CAPTION} with my daughter` })), "minors");
  assert.equal(failsOn(post({ alt: "Image may contain: 1 person, standing and child" })), "minors");
  assert.equal(failsOn(post({ caption: `${CAPTION}, she is 6 years old today` })), "minors");
  assert.equal(failsOn(post({ caption: `${CAPTION}, we are 30 years old now` })), null);
  assert.equal(failsOn(post({ caption: `${CAPTION} with my sister` })), null);
  // Added in screen version 2.
  for (const hint of ["my little girl", "#kidmodel", "#babygirl", "the best big brother", "her lil sis"]) {
    assert.equal(failsOn(post({ caption: `${CAPTION} ${hint}` })), "minors", hint);
  }
});

test("language", () => {
  assert.equal(failsOn(post({ caption: `${CAPTION} and it was fucking great` })), "language");
  assert.equal(failsOn(post({ caption: `${CAPTION} #thatsthatshit` })), "language");
  assert.equal(failsOn(post({ caption: `${CAPTION} by the dam` })), null);
});

test("identity", () => {
  const file = "sunny.days_blog-123.info";
  assert.equal(failsOn(post({ file, caption: `${CAPTION} Find me as SunnyDaysBlog everywhere` })), "identity");
  // The account's own hashtag is removed by the cleaner, so it does not fail.
  assert.equal(failsOn(post({ file, caption: `${CAPTION} #sunnydaysblogtravels` })), null);
  assert.equal(cleanCaption("Off we go #sunnydaysblogtravels #paris", { user: "sunny.days_blog" }), "Off we go #paris");
  assert.equal(cleanCaption("Off we go #sunnydaysblogtravels", {}), "Off we go #sunnydaysblogtravels");
});

test("text", () => {
  assert.equal(failsOn(post({ alt: "Image may contain: text that says 'OPEN'" })), "text");
  assert.equal(failsOn(post({ alt: "Image may contain: 1 person, smiling" })), null);
});

test("cleanCaption", () => {
  assert.equal(cleanCaption("Thanks @a.b for this! https://x.co/1 mail me a@b.co #sun"), "Thanks for this! mail me #sun");
  assert.equal(cleanCaption("Call +44 20 7946 0958 or 555-123-4567 now"), "Call or now");
  assert.equal(cleanCaption("Line one\n\n\n\nLine two 🌊 www.example.com"), "Line one\n\nLine two 🌊");
  assert.equal(cleanCaption("@only.a.mention https://x.co"), "");
  // A credit left hanging by a removed mention goes too.
  assert.equal(cleanCaption("Golden hour by the lake. PC: @some.one"), "Golden hour by the lake.");
  assert.equal(cleanCaption("Golden hour by the lake 📸: @some.one"), "Golden hour by the lake");
  assert.equal(cleanCaption("I love photography"), "I love photography");
});

test("screenCounts counts the posts left after each rule", () => {
  const posts = [post({ postId: "1" }), post({ postId: "2", type: "GraphSidecar" }), post({ postId: "3", alt: "child" }), post({ postId: "4" })];
  const counts = screenCounts(posts, new Set(["1", "2", "3"]));
  assert.deepEqual(
    counts.map((c) => c.remaining),
    [2, 2, 2, 2, 2, 2, 1, 1, 1, 1],
  );
  assert.equal(counts[0].id, "onePhoto");
  assert.ok(counts.every((c) => typeof c.label === "string"));
});

test("pickCandidates is seeded, capped at twice the quota, and takes all of a short category", () => {
  const survivors = [];
  for (let i = 0; i < 60; i++) survivors.push(post({ postId: String(5000 + i), category: "fashion" }));
  for (let i = 0; i < 3; i++) survivors.push(post({ postId: String(7000 + i), category: "pet" }));
  const a = pickCandidates(survivors);
  const b = pickCandidates([...survivors].reverse());
  assert.deepEqual(a.map((p) => p.postId), b.map((p) => p.postId));
  assert.equal(a.filter((p) => p.category === "fashion").length, 42);
  assert.equal(a.filter((p) => p.category === "pet").length, 3);
  const c = pickCandidates(survivors, { seed: 1 });
  assert.notDeepEqual(a.map((p) => p.postId), c.map((p) => p.postId));
});

// A full set of 60 candidates with sharpened photos, one per quota slot.
function candidates60() {
  const out = [];
  let n = 1;
  for (const [category, quota] of Object.entries(POOL_QUOTA)) {
    for (let i = 0; i < quota; i++, n++) {
      out.push({
        postId: String(1_000_000 + n * 7),
        category,
        caption: `Thanks @friend.${n} for the day https://x.co/${n} ${CAPTION}`,
        likes: n * 10,
        comments: n,
        year: 2017,
        upscaled: `upscaled/${n}.webp`,
      });
    }
  }
  return out;
}

test("checkSelection passes a full selection and reports each problem", () => {
  const cands = candidates60();
  const keep = cands.map((c) => c.postId);
  assert.deepEqual(checkSelection(keep, cands).problems, []);
  assert.equal(checkSelection(keep, cands).ok, true);

  const unknown = checkSelection([...keep.slice(1), "999"], cands);
  assert.equal(unknown.ok, false);
  assert.ok(unknown.problems.some((p) => /999 is not a candidate/.test(p)));
  assert.ok(unknown.problems.some((p) => /fashion has 20 kept, quota is 21/.test(p)));

  const dup = checkSelection([...keep, keep[0]], cands);
  assert.ok(dup.problems.some((p) => /kept twice/.test(p)));

  const short = checkSelection(keep.filter((id) => cands.find((c) => c.postId === id).category !== "pet"), cands);
  assert.ok(short.problems.some((p) => /pet has 0 kept, quota is 2/.test(p)));
  assert.equal(short.perCategory.pet, 0);

  const blurry = cands.map((c, i) => (i === 5 ? { ...c, upscaled: null } : c));
  assert.ok(checkSelection(keep, blurry).problems.some((p) => /no sharpened photo/.test(p)));
});

test("cropBox centre-crops into 4:5 to 1.91:1", () => {
  assert.deepEqual(cropBox(1024, 1024), { x: 0, y: 0, w: 1024, h: 1024 });
  assert.deepEqual(cropBox(1024, 2048), { x: 0, y: 384, w: 1024, h: 1280 });
  assert.deepEqual(cropBox(2048, 512), { x: 535, y: 0, w: 978, h: 512 });
  assert.deepEqual(cropBox(1080, 1350), { x: 0, y: 0, w: 1080, h: 1350 });
});

test("the committed handles.json has enough unique, well-formed handles", () => {
  const handles = JSON.parse(readFileSync(handlesPath, "utf8"));
  const all = [];
  for (const [category, quota] of Object.entries(POOL_QUOTA)) {
    const list = handles[category] ?? [];
    assert.ok(list.length >= 2 * quota, `${category} has ${list.length} handles, needs ${2 * quota}`);
    for (const h of list) {
      assert.match(h.author, /^[a-z0-9._]+$/);
      assert.ok(h.name && h.name.trim(), `${h.author} has no name`);
      all.push(h.author);
    }
  }
  assert.equal(new Set(all).size, all.length, "a handle appears twice");
});

test("buildPool gives 60 unique ids and authors, is seeded, and keeps captions clean", () => {
  const handles = JSON.parse(readFileSync(handlesPath, "utf8"));
  const cands = candidates60();
  const dims = Object.fromEntries(cands.map((c) => [c.postId, { width: 1080, height: 1350 }]));
  const a = buildPool([...cands].reverse(), handles, dims);
  const b = buildPool(cands, handles, dims);
  assert.deepEqual(a, b);
  assert.equal(a.length, 60);
  assert.equal(a[0].id, "f01");
  assert.equal(a[59].id, "f60");
  assert.equal(new Set(a.map((e) => e.id)).size, 60);
  assert.equal(new Set(a.map((e) => e.author)).size, 60);
  assert.deepEqual(
    [...new Set(a.map((e) => e.category))],
    Object.keys(POOL_QUOTA),
  );
  for (const e of a) {
    assert.ok(!/@|https?:|www\./.test(e.caption), e.caption);
    assert.ok(AGES.includes(e.age));
    assert.equal(e.source.dataset, "kim2020");
    assert.equal(e.width, 1080);
    assert.ok(handles[e.category].some((h) => h.author === e.author));
  }
  const fashion = a.filter((e) => e.category === "fashion").map((e) => e.source.postId);
  assert.deepEqual(fashion, [...fashion].sort());
  const c = buildPool(cands, handles, dims, { seed: 7 });
  assert.notDeepEqual(a.map((e) => e.author), c.map((e) => e.author));
});
