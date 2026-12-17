// Pure helpers for working with claimreview-data records. No I/O, so the
// browse filter and the claim/source invariant can be unit-tested directly.

const ENTITIES = {
  "&quot;": '"',
  "&#34;": '"',
  "&amp;": "&",
  "&#38;": "&",
  "&apos;": "'",
  "&#39;": "'",
  "&#x27;": "'",
  "&lt;": "<",
  "&gt;": ">",
  "&nbsp;": " ",
  "&#160;": " ",
  "&rsquo;": "’",
  "&lsquo;": "‘",
  "&rdquo;": "”",
  "&ldquo;": "“",
  "&hellip;": "…",
};

export function decodeEntities(s) {
  return String(s ?? "").replace(/&[a-z#0-9]+;/gi, (m) => ENTITIES[m.toLowerCase()] ?? m);
}

// Canonical form used both when writing claim.text from a record and when the
// validator checks that claim.text still matches claim.source.claimText.
export function normalizeClaim(s) {
  let t = decodeEntities(s).replace(/\s+/g, " ").trim();
  t = t.replace(/^["'“‘]+/, "").replace(/["'”’]+$/, "");
  t = t.replace(/[.\s]+$/, "");
  return t ? t[0].toUpperCase() + t.slice(1) : t;
}

export function claimTextOf(record) {
  const raw = Array.isArray(record.claim_text) ? record.claim_text[0] : record.claim_text;
  return decodeEntities(raw ?? "").replace(/\s+/g, " ").trim();
}

export function originalRating(record) {
  return record.reviews?.[0]?.original_label ?? record.label ?? "";
}

export function datePublished(record) {
  return record.reviews?.[0]?.date_published ?? null;
}

// Only unambiguous "false" ratings. "Mostly false", "misleading", "unproven"
// and friends are out; the study needs claims a checker rejected outright.
export function isFalseRating(rating) {
  const r = String(rating ?? "").trim().toLowerCase();
  if (/^(mostly|partly|partially|half)\b/.test(r)) return false;
  return /^(false|incorrect|fake|pants on fire|not true|untrue|fiction)\b/.test(r) || r === "no" || r === "wrong";
}

// Reads like a proposition a participant can rate on a belief scale.
export function isStatementShaped(t) {
  if (t.length < 25 || t.length > 160) return false;
  if (/\?\s*$/.test(t)) return false;
  if (/^(video|photo|image|picture|screenshot|footage|clip|this)\b/i.test(t)) return false;
  // Title Case headlines ("Pineapple Juice Does Detox")
  const words = t.split(/\s+/);
  const capitalized = words.filter((w) => /^[A-Z][a-z]/.test(w)).length;
  if (words.length >= 4 && capitalized / words.length > 0.7) return false;
  return true;
}

export const HEALTH_TERMS =
  /\b(vitamin|vitamins|cancer|vaccine|vaccines|vaccination|hpv|diet|detox|sugar|salt|msg|glutamate|microwave|arthritis|cholesterol|immune|immunity|cure|cures|curing|headache|migraine|caffeine|coffee|alcohol|sleep|antibiotic|fluoride|gluten|organic|toxin|toxins|fasting|weight loss|calorie|calories|nutrient|nutrients|blood pressure|diabetes|heart|brain|memory|metabolism|hydration|dehydration|honey|garlic|turmeric|ginger|lemon|apple cider|eggs|milk|dairy|meat|fat|carbs|protein|supplement|supplements|remedy|remedies|common cold|flu|virus|bacteria|sunscreen|skin|hair|teeth|tooth|eyes|eyesight|vision|hearing|bone|bones|muscle|exercise|stretching|posture|smoking|vape|vaping|cannabis|cbd|pregnancy|pregnant|fertility|sperm|menstrual|period|autism|adhd|depression|anxiety|cholesterol|liver|kidney|kidneys|digestion|gut|probiotic|fever|infection|inflammation|deodorant|aluminum|plastic|bpa|5g|wifi|radiation|cell phone|mobile phone|bluetooth|seed oil|seed oils|aspartame|sweetener|soda|energy drink|water|hydrate|hangover|acne|wrinkles|collagen|hormone|hormones|testosterone|estrogen|thyroid|asthma|allergy|allergies|eczema|cold water|hot water|ice bath|sauna|blue light|screens|reading|glasses|cracking|knuckles|swimming|eating|swallow|chewing gum|carrots|spinach|banana|bananas|chocolate|wine|beer|juice|smoothie|tea|green tea|alkaline|ph|oxygen|breathing|sneeze|yawn|hiccup)\b/i;

// Transient, political, or media-forensic claims that do not suit an evergreen
// health-myth stimulus.
export const EXCLUDE_TERMS =
  /\b(video|photo|photograph|image|picture|footage|posted|viral|tweet|tweeted|shows|showing|shown|said|says|saying|stated|announced|claimed|president|prime minister|minister|governor|senator|congress|senate|parliament|bill|election|party|campaign|trump|biden|harris|obama|clinton|modi|gandhi|putin|zelensky|netanyahu|israel|gaza|palestin|ukraine|russia|china|chinese|india|indian|pakistan|nigeria|kenya|africa|africa|australia|australian|uk|britain|british|american|america|usa|u\.s\.|kerala|maharashtra|bjp|congress party|covid|covid-19|coronavirus|sars-cov|pandemic|lockdown|pfizer|moderna|astrazeneca|ivermectin|hydroxychloroquine|mask|masks|wuhan|who\b.*\bissues|bill gates|gates|soros|fauci|rfk|kennedy|musk|bezos|guinness|record|killed|deaths|died|dead|hospital|hospitals|outbreak|reported|report|according|study says|study finds|new study|\d{4}|\$|%|₹|ksh|per cent|percent|million|billion|thousand)\b/i;

export function recordToCandidate(record) {
  const claim = claimTextOf(record);
  return {
    claim,
    normalized: normalizeClaim(claim),
    rating: decodeEntities(originalRating(record)).replace(/\s+/g, " ").trim(),
    label: record.label,
    checker: record.fact_checker?.name ?? record.fact_checker?.domain ?? "?",
    domain: record.fact_checker?.domain ?? "?",
    language: record.fact_checker?.language ?? "?",
    ifcn: Boolean(record.fact_checker?.ifcn_url),
    date: datePublished(record),
    url: record.review_url,
  };
}

// Filters a claimreview-data snapshot down to browsable stimulus candidates.
// grep: case-insensitive regex source applied to the claim text (bypasses the
// health-term filter so a targeted search like "coffee" can surface everything).
export function browseCandidates(reviews, { grep, since, checker, limit = 80, language = "English" } = {}) {
  const grepRe = grep ? new RegExp(grep, "i") : null;
  const sinceIso = since ? `${since}` : null;
  const seen = new Set();
  const out = [];
  for (const r of reviews) {
    if (r.label !== "not_credible") continue;
    if (language && r.fact_checker?.language !== language) continue;
    if (!r.review_url || !r.fact_checker?.domain) continue;
    if (checker && !r.fact_checker.domain.includes(checker)) continue;
    const c = recordToCandidate(r);
    if (!isFalseRating(c.rating)) continue;
    if (!isStatementShaped(c.claim)) continue;
    if (grepRe) {
      if (!grepRe.test(c.claim)) continue;
    } else if (!HEALTH_TERMS.test(c.claim) || EXCLUDE_TERMS.test(c.claim)) {
      continue;
    }
    if (sinceIso && (!c.date || c.date < sinceIso)) continue;
    const key = c.normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  out.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  return out.slice(0, limit);
}

// The one-to-one invariant: our claim wording must be the checker's wording.
export function claimMatchesSource(pack) {
  const src = pack?.claim?.source?.claimText;
  if (!src) return false;
  return normalizeClaim(pack.claim.text) === normalizeClaim(src);
}

// Shared by hydrate-packs.mjs (--apply, --create) and buildPackSkeleton below,
// so there is exactly one copy of each map.
export const LABEL_TO_VERDICT = {
  not_credible: "false",
  uncertain: "misleading",
  mostly_credible: null, // too weak to debunk against; skipped
  credible: null,
  not_verifiable: null,
  check_me: null,
};

export const PRETTY_NAMES = {
  "snopes.com": "Snopes",
  "factcheck.org": "FactCheck.org",
  "politifact.com": "PolitiFact",
  "fullfact.org": "Full Fact",
  "afp.com": "AFP Fact Check",
  "reuters.com": "Reuters Fact Check",
  "apnews.com": "AP Fact Check",
  "healthfeedback.org": "Health Feedback",
  "sciencefeedback.co": "Science Feedback",
  "leadstories.com": "Lead Stories",
  "usatoday.com": "USA Today Fact Check",
  "aap.com.au": "AAP FactCheck",
};

// Normalizes a URL for equality comparisons: lowercase, no protocol, no
// leading www., no trailing slash, no #fragment. Used to match a --from URL
// against a record's review_url.
export function canonicalUrl(u) {
  let s = String(u ?? "").trim().toLowerCase();
  s = s.replace(/^[a-z]+:\/\//, "");
  s = s.replace(/^www\./, "");
  s = s.replace(/#.*$/, "");
  s = s.replace(/\/+$/, "");
  return s;
}

const KEYWORD_STOPWORDS = new Set([
  "the", "and", "can", "you", "your", "will", "give", "are", "is", "in", "of", "to",
  "a", "an", "that", "this", "with", "for", "from", "such", "as", "than", "more",
  "into", "not", "does", "do", "it", "its", "by", "on", "or", "be", "has", "have",
  "was", "were", "at", "all", "any", "may", "cause", "causes", "caused", "make",
  "makes", "made", "get", "gets", "people", "person", "kids", "children",
]);

// Content-word keywords from a claim, in order of first appearance, deduped,
// capped at 8. Guaranteed to return at least 2 words for any realistic claim;
// falls back to the two longest tokens if stopword removal leaves fewer than 2.
export function keywordsFromClaim(claim) {
  const tokens = String(claim ?? "").toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
  const seen = new Set();
  const deduped = [];
  for (const t of tokens) {
    if (!seen.has(t)) {
      seen.add(t);
      deduped.push(t);
    }
  }
  const kept = deduped.filter((t) => !KEYWORD_STOPWORDS.has(t)).slice(0, 8);
  if (kept.length >= 2) return kept;
  const byLength = [...deduped].sort(
    (a, b) => b.length - a.length || deduped.indexOf(a) - deduped.indexOf(b)
  );
  return byLength.slice(0, 2);
}

// Small deterministic string hash (djb2-ish), used to pick a stable theme /
// placeholder-video index from a pack id without a lookup table.
export function stableHash(s) {
  let h = 5381;
  for (let i = 0; i < String(s ?? "").length; i++) {
    h = (h * 33 + s.charCodeAt(i)) >>> 0;
  }
  return h >>> 0;
}

function packQueryFrom(claimText) {
  return claimText.toLowerCase().replace(/[.!?]+$/, "");
}

// Builds a schema-valid pack skeleton from a claimreview-data record: real
// claim wording, verdict, fact-checker and provenance; placeholder script,
// media references, SERP results and chat answer, all clearly marked
// [PLACEHOLDER] so the validator can tell drafts from finished packs.
export function buildPackSkeleton(record, { id, release }) {
  const verdict = LABEL_TO_VERDICT[record.label];
  if (!verdict) {
    throw new Error(
      `cannot build a pack skeleton from label "${record.label}" (only not_credible/uncertain records map to a verdict)`
    );
  }

  const claimText = normalizeClaim(claimTextOf(record));
  const domain = record.fact_checker?.domain;
  const factChecker = PRETTY_NAMES[domain] ?? record.fact_checker?.name ?? domain;
  const review = record.reviews?.[0] ?? {};
  const originalLabelText = decodeEntities(originalRating(record)).replace(/\s+/g, " ").trim();
  const dateStr = (datePublished(record) ?? "").slice(0, 10) || "an undated date";

  const canonicalScript =
    `[PLACEHOLDER] Correction script not yet written. Claim: "${claimText}". ` +
    `${factChecker} rated it "${originalLabelText}" on ${dateStr}. The final script leads ` +
    `with the fact, states the myth once with a warning, explains the fallacy, and cites ` +
    `the fact-checker. Source: ${record.review_url}`;

  const chatAnswer =
    `[PLACEHOLDER] Scripted chat answer not yet written. ${factChecker} rated this claim ` +
    `"${originalLabelText}"; write a conversational correction here before launch.`;

  const keywords = keywordsFromClaim(claimText);
  const kw3 = keywords.slice(0, 3).join(" ");

  const serp = [
    {
      title: `[PLACEHOLDER] The Hidden Truth About ${keywords[0] ?? "This"}`,
      url: `https://example-health-blog.invalid/${keywords[0] ?? "claim"}-hidden-truth`,
      snippet: `[PLACEHOLDER] What they don't want you to know about ${kw3}...`,
      stance: "misleading",
    },
    {
      title: `[PLACEHOLDER] I Tried Avoiding ${keywords[0] ?? "This"} for 30 Days`,
      url: `https://example-wellness-tips.invalid/${keywords[0] ?? "claim"}-30-day-story`,
      snippet: `[PLACEHOLDER] A personal experiment and what happened next...`,
      stance: "misleading",
    },
    {
      title: `[PLACEHOLDER] Wikipedia: ${kw3}`,
      url: `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(kw3)}`,
      snippet: `[PLACEHOLDER] Background reading on ${kw3}.`,
      stance: "neutral",
    },
    {
      title: `[PLACEHOLDER] PubMed search: ${kw3}`,
      url: `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(kw3)}`,
      snippet: `[PLACEHOLDER] Peer-reviewed literature on ${kw3}.`,
      stance: "neutral",
    },
    {
      title: `[PLACEHOLDER] 5 Natural Ways to Deal With ${keywords[0] ?? "This"}`,
      url: `https://example-natural-cures.invalid/${keywords[0] ?? "claim"}-natural-remedies`,
      snippet: `[PLACEHOLDER] Skip the pharmacy with these traditional remedies...`,
      stance: "misleading",
    },
    {
      title: `[PLACEHOLDER] Mayo Clinic search: ${kw3}`,
      url: `https://www.mayoclinic.org/search/search-results?q=${encodeURIComponent(kw3)}`,
      snippet: `[PLACEHOLDER] Clinical guidance related to ${kw3}.`,
      stance: "neutral",
    },
    {
      title: `Fact check: ${claimText}`,
      url: record.review_url,
      snippet: `${factChecker} rated this claim "${originalLabelText}" on ${dateStr}.`,
      stance: "corrective",
    },
    {
      title: `[PLACEHOLDER] CDC search: ${kw3}`,
      url: `https://search.cdc.gov/search/?query=${encodeURIComponent(kw3)}`,
      snippet: `[PLACEHOLDER] Official public-health guidance on ${kw3}.`,
      stance: "neutral",
    },
  ].map((r, i) => ({ id: `r${i + 1}`, ...r }));

  return {
    id,
    claim: {
      text: claimText,
      verdict,
      factChecker,
      factCheckUrl: record.review_url,
      source: {
        dataset: "MartinoMensio/claimreview-data",
        release,
        claimText: claimTextOf(record),
        label: record.label,
        originalLabel: review.original_label ?? null,
        factCheckerDomain: domain,
        ifcn: Boolean(record.fact_checker?.ifcn_url),
        datePublished: review.date_published ?? null,
        hydratedAt: new Date().toISOString(),
      },
    },
    canonicalScript,
    query: packQueryFrom(claimText),
    queryKeywords: keywords,
    renditions: {
      video: { src: "video.mp4", poster: "poster.svg", durationS: 10 },
      carousel: {
        cards: [1, 2, 3, 4, 5, 6].map((n) => `cards/card-${n}.svg`),
      },
      infographic: { src: "infographic.svg" },
      text: { body: canonicalScript },
    },
    serp,
    chatAnswer,
  };
}
