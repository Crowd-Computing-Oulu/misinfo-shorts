// Pure helpers for write-script.mjs: article cleaning, prompt assembly, output
// schema, SERP slotting, and the pack update. No network, no filesystem, so the
// whole generation step can be unit-tested and reproduced from cached inputs.
import { createHash } from "node:crypto";
import { z } from "zod";
import { decodeEntities } from "./claims.mjs";

export const sha256 = (s) => createHash("sha256").update(String(s)).digest("hex");

export const wordCount = (s) => String(s ?? "").trim().split(/\s+/).filter(Boolean).length;

// Fixed slot order for the eight search results, identical for every topic.
// The model writes the three misleading and four neutral ones; the study
// inserts the fact-check article itself at the corrective slot. Each result
// is given an id, r1 to r8, in slot order, so click and impression events can
// log which one fired.
export const SERP_ORDER = ["misleading", "misleading", "neutral", "neutral", "misleading", "neutral", "corrective", "neutral"];

export const GeneratedSchema = z.object({
  canonicalScript: z.string(),
  chatAnswer: z.string(),
  serp: z
    .array(
      z.object({
        title: z.string(),
        url: z.string(),
        snippet: z.string(),
        stance: z.enum(["misleading", "neutral"]),
      })
    )
    .length(7),
});

export const SCRIPT_WORDS = [100, 145];
export const CHAT_WORDS = [110, 160];

// Reduce a fact-check article page to readable text. Prefers <article>/<main>
// when present, drops scripts, styles, navigation and markup, decodes entities.
export function htmlToText(html, maxChars = 40000) {
  let s = String(html ?? "");
  const region = s.match(/<article[\s>][\s\S]*?<\/article>/i)?.[0] ?? s.match(/<main[\s>][\s\S]*?<\/main>/i)?.[0] ?? s;
  s = region
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|iframe)[\s>][\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr|blockquote|figcaption)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  s = decodeEntities(s)
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return s.length > maxChars ? s.slice(0, maxChars) : s;
}

// The prompt file keeps its human-readable preamble above a "---" line; only
// what follows the line is sent to the model.
export function systemPromptFrom(promptFileText) {
  const i = promptFileText.indexOf("\n---\n");
  if (i < 0) throw new Error("prompt file has no '---' separator");
  return promptFileText.slice(i + 5).trim();
}

export function userPromptFor(pack, articleText) {
  const c = pack.claim;
  return [
    `Claim, in the fact-checker's wording: "${c.text}"`,
    `Fact-checker: ${c.factChecker}`,
    `Their rating: "${c.source?.originalLabel ?? c.verdict}"`,
    `Fact-check URL: ${c.factCheckUrl}`,
    `Published: ${c.source?.datePublished ?? "unknown"}`,
    "",
    "Full text of the fact-check article:",
    "<article>",
    articleText,
    "</article>",
  ].join("\n");
}

export function slotSerp(generated, corrective) {
  const misleading = generated.filter((r) => r.stance === "misleading");
  const neutral = generated.filter((r) => r.stance === "neutral");
  if (misleading.length !== 3 || neutral.length !== 4) {
    throw new Error(`expected 3 misleading + 4 neutral results, got ${misleading.length} + ${neutral.length}`);
  }
  for (const r of misleading) {
    if (!/\.example(\/|$)/i.test(r.url)) throw new Error(`misleading result must use a .example domain: ${r.url}`);
  }
  return SERP_ORDER.map((stance, i) => {
    const base =
      stance === "corrective" ? corrective : stance === "misleading" ? misleading.shift() : neutral.shift();
    return { id: `r${i + 1}`, ...base, stance };
  });
}

export function correctiveResultFor(pack) {
  const rating = String(pack.claim.source?.originalLabel ?? "False").replace(/\s+/g, " ").trim();
  return {
    title: `Fact check: ${pack.claim.text}`,
    url: pack.claim.factCheckUrl,
    snippet: `${pack.claim.factChecker} rated this claim "${rating.length > 120 ? rating.slice(0, 117) + "..." : rating}"`,
  };
}

export function checkLengths(out) {
  const problems = [];
  const sw = wordCount(out.canonicalScript);
  const cw = wordCount(out.chatAnswer);
  if (sw < SCRIPT_WORDS[0] || sw > SCRIPT_WORDS[1]) problems.push(`canonicalScript is ${sw} words (want ${SCRIPT_WORDS.join("-")})`);
  if (cw < CHAT_WORDS[0] || cw > CHAT_WORDS[1]) problems.push(`chatAnswer is ${cw} words (want ${CHAT_WORDS.join("-")})`);
  if (/—/.test(out.canonicalScript + out.chatAnswer)) problems.push("output contains an em dash");
  return problems;
}

// Returns a new pack with the generated text applied and provenance recorded.
// claim.* is never touched here.
export function applyGeneration(pack, out, provenance) {
  const serp = slotSerp(out.serp, correctiveResultFor(pack));
  return {
    ...pack,
    canonicalScript: out.canonicalScript.trim(),
    chatAnswer: out.chatAnswer.trim(),
    serp,
    renditions: { ...pack.renditions, text: { ...pack.renditions.text, body: out.canonicalScript.trim() } },
    generation: provenance,
  };
}
