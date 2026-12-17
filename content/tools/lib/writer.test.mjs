import { test } from "node:test";
import assert from "node:assert/strict";
import { PackSchema } from "../../schema.ts";
import {
  htmlToText,
  systemPromptFrom,
  userPromptFor,
  slotSerp,
  correctiveResultFor,
  checkLengths,
  applyGeneration,
  GeneratedSchema,
  SERP_ORDER,
} from "./writer.mjs";
import { composeFeed } from "./feed.mjs";

// A schema-valid feed for fixtures; the writer never touches pack.feed.
const fixtureFeed = () =>
  composeFeed(
    Array.from({ length: 8 }, (_, i) => ({ id: `f0${i + 1}`, author: `f${i}`, name: `F ${i}`, caption: "c", likes: 1, comments: 1, age: "1h", width: 1080, height: 1350 })),
    { unitAt: 4 }
  );

test("htmlToText prefers the article region and strips chrome, tags and entities", () => {
  const html = `<html><head><style>p{}</style><script>x()</script></head><body><nav>Menu</nav>
  <article><h1>Title &amp; more</h1><p>First&nbsp;para.</p><p>Second para.</p></article><footer>foot</footer></body></html>`;
  const t = htmlToText(html);
  assert.equal(t, "Title & more\nFirst para.\nSecond para.");
  assert.ok(!t.includes("Menu") && !t.includes("foot") && !t.includes("x()"));
});

test("htmlToText caps length", () => {
  assert.equal(htmlToText("<p>" + "a".repeat(100) + "</p>", 10).length, 10);
});

test("systemPromptFrom returns only what follows the --- separator", () => {
  assert.equal(systemPromptFrom("# preamble\nnotes\n---\nYou write.\nMore."), "You write.\nMore.");
  assert.throws(() => systemPromptFrom("no separator"));
});

const pack = {
  id: "t",
  claim: {
    text: "Carrots give you night vision",
    verdict: "false",
    factChecker: "Snopes",
    factCheckUrl: "https://www.snopes.com/fact-check/carrots-night-vision/",
    source: { dataset: "d", release: "r", claimText: "Carrots give you night vision.", label: "not_credible", originalLabel: "False", factCheckerDomain: "snopes.com", ifcn: true, datePublished: "2024-04-03", hydratedAt: "2026-09-17T00:00:00Z" },
  },
  canonicalScript: "[PLACEHOLDER] x",
  query: "carrots give you night vision",
  queryKeywords: ["carrots", "vision"],
  renditions: { video: { src: "video.mp4", poster: "poster.svg", durationS: 10 }, carousel: { cards: ["cards/card-1.svg", "cards/card-2.svg", "cards/card-3.svg", "cards/card-4.svg", "cards/card-5.svg", "cards/card-6.svg"] }, infographic: { src: "infographic.svg" }, text: { body: "[PLACEHOLDER] x" } },
  serp: Array.from({ length: 8 }, (_, i) => ({ id: `r${i + 1}`, title: `p${i}`, url: "https://x.example/", snippet: "s", stance: "neutral" })),
  chatAnswer: "[PLACEHOLDER]",
  feed: fixtureFeed(),
};

test("userPromptFor carries the claim, checker, rating, URL and the article", () => {
  const p = userPromptFor(pack, "ARTICLE BODY");
  for (const needle of ['"Carrots give you night vision"', "Snopes", '"False"', pack.claim.factCheckUrl, "2024-04-03", "<article>\nARTICLE BODY\n</article>"]) {
    assert.ok(p.includes(needle), `missing ${needle}`);
  }
});

const gen = (over = {}) => ({
  canonicalScript: Array.from({ length: 120 }, (_, i) => `w${i}`).join(" "),
  chatAnswer: Array.from({ length: 130 }, (_, i) => `c${i}`).join(" "),
  serp: [
    { title: "m1", url: "https://blog.example/a", snippet: "s", stance: "misleading" },
    { title: "n1", url: "https://en.wikipedia.org/wiki/Carrot", snippet: "s", stance: "neutral" },
    { title: "m2", url: "https://mom.example/b", snippet: "s", stance: "misleading" },
    { title: "n2", url: "https://nhs.example/c", snippet: "s", stance: "neutral" },
    { title: "n3", url: "https://cdc.example/d", snippet: "s", stance: "neutral" },
    { title: "m3", url: "https://clicks.example/e", snippet: "s", stance: "misleading" },
    { title: "n4", url: "https://enc.example/f", snippet: "s", stance: "neutral" },
  ],
  ...over,
});

test("GeneratedSchema accepts a well-formed output and rejects a corrective stance from the model", () => {
  assert.ok(GeneratedSchema.safeParse(gen()).success);
  const bad = gen();
  bad.serp[0].stance = "corrective";
  assert.equal(GeneratedSchema.safeParse(bad).success, false);
});

test("slotSerp places results in the fixed order with the fact-check at the corrective slot", () => {
  const out = slotSerp(gen().serp, correctiveResultFor(pack));
  assert.deepEqual(out.map((r) => r.stance), SERP_ORDER);
  assert.equal(out[6].url, pack.claim.factCheckUrl);
  assert.equal(out[6].title, "Fact check: Carrots give you night vision");
  assert.deepEqual(out.filter((r) => r.stance === "misleading").map((r) => r.title), ["m1", "m2", "m3"]);
  assert.deepEqual(out.filter((r) => r.stance === "neutral").map((r) => r.title), ["n1", "n2", "n3", "n4"]);
  assert.deepEqual(out.map((r) => r.id), ["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8"]);
});

test("slotSerp rejects wrong stance counts and real domains on misleading results", () => {
  const wrongCount = gen().serp.map((r, i) => (i === 0 ? { ...r, stance: "neutral" } : r));
  assert.throws(() => slotSerp(wrongCount, correctiveResultFor(pack)), /3 misleading/);
  const realDomain = gen().serp.map((r, i) => (i === 0 ? { ...r, url: "https://healthblog.com/x" } : r));
  assert.throws(() => slotSerp(realDomain, correctiveResultFor(pack)), /\.example/);
});

test("checkLengths flags scripts and answers outside the bands and any em dash", () => {
  assert.deepEqual(checkLengths(gen()), []);
  assert.match(checkLengths(gen({ canonicalScript: "too short" }))[0], /canonicalScript is 2 words/);
  assert.match(checkLengths(gen({ chatAnswer: "x ".repeat(200) }))[0], /chatAnswer is 200 words/);
  assert.match(checkLengths(gen({ chatAnswer: gen().chatAnswer + " — tail" }))[0], /em dash/);
});

test("applyGeneration writes script, text body, chat answer, serp and provenance, leaves claim alone, and stays schema-valid", () => {
  const prov = { promptVersion: "v1", promptSha256: "p", model: "claude-opus-5", modelServed: "claude-opus-5", effort: "high", articleUrl: pack.claim.factCheckUrl, articleSha256: "a", generatedAt: "2026-09-17T00:00:00Z" };
  const out = applyGeneration(pack, gen(), prov);
  assert.equal(out.canonicalScript, gen().canonicalScript);
  assert.equal(out.renditions.text.body, gen().canonicalScript);
  assert.equal(out.chatAnswer, gen().chatAnswer);
  assert.equal(out.serp.length, 8);
  assert.deepEqual(out.claim, pack.claim);
  assert.deepEqual(out.generation, prov);
  const parsed = PackSchema.safeParse(out);
  assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
  assert.ok(parsed.data.generation, "schema must keep the generation block");
});
