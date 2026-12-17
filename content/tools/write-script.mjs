#!/usr/bin/env node
// Drafts the stimulus text for a pack from its fact-check article with a pinned
// model and a versioned prompt, then records provenance in pack.json.
//
// Inputs per pack: claim (fact-checker's wording), fact-checker, rating, and the
// full text of the fact-check article (fetched once, cached under
// content/.cache/articles/, hashed into the provenance block).
// Outputs per pack: canonicalScript, renditions.text.body, chatAnswer, serp
// (fixed slot order, fact-check article at the corrective slot), and a
// `generation` block (prompt version + hash, model requested + served, effort,
// article hash, timestamp, usage). Placeholder media is regenerated from the
// new script. claim.* is never modified.
//
// The prompt lives in private/prompts/ (see content/writer.json). Changing the
// prompt means a new version file, a rerun of every pack, and a fresh review.
// Human edits to the generated text happen afterwards in git, so the diff
// between generated and final text stays visible.
//
// Usage:
//   node content/tools/write-script.mjs --dry-run [--pack <id>]      # fetch + show prompt sizes, no API call
//   node content/tools/write-script.mjs --pack <id>                  # draft one pack (placeholder scripts only)
//   node content/tools/write-script.mjs                              # draft every pack still on a placeholder
//   node content/tools/write-script.mjs --pack <id> --force          # redraft, overwriting a written script
//   node content/tools/write-script.mjs --pack <id> --article <file> # use a saved article (paywalled / bot-walled sites)
//   node content/tools/write-script.mjs --attempts 5                 # allow more resamples on length rejection (default 3)
//
// Auth: the key named by writer.json's apiKeyEnv (OPENROUTER_API_KEY), read from
// the environment or app/.env.local. OpenRouter accepts the Anthropic Messages
// format, so the Anthropic SDK is used unchanged with baseURL swapped; the model
// id carries OpenRouter's "anthropic/" prefix.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from "node:fs";
import net from "node:net";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { packsDir, setDir } from "./lib/paths.mjs";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { generateMediaFor } from "./gen-cards.mjs";
import {
  GeneratedSchema,
  applyGeneration,
  checkLengths,
  htmlToText,
  sha256,
  systemPromptFrom,
  userPromptFor,
  wordCount,
} from "./lib/writer.mjs";

// Node's Happy Eyeballs family autoselection hangs on networks where IPv6 is
// black-holed (seen 2026-09-17 on a VPN: registry.npmjs.org and
// api.anthropic.com both ETIMEDOUT from Node while curl worked). Plain IPv4
// connects are fine, so turn autoselection off for this process.
net.setDefaultAutoSelectFamily(false);

const here = path.dirname(fileURLToPath(import.meta.url));
const contentDir = path.join(here, "..");
const articleCache = path.join(contentDir, ".cache", "articles");

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const has = (name) => args.includes(`--${name}`);
const onlyPack = flag("pack");
const dryRun = has("dry-run");
const force = has("force");
const articleOverride = flag("article");
// Outputs outside the length bands are rejected and the same request is sent
// again, up to this many times. The prompt never changes between attempts; the
// attempt count is recorded in the pack's provenance.
const maxAttempts = flag("attempts") ? Number(flag("attempts")) : 3;

const config = JSON.parse(readFileSync(path.join(contentDir, "writer.json"), "utf8"));
const promptPath = path.join(setDir, config.promptFile);
if (!existsSync(promptPath)) {
  console.error(`No writing prompt at ${promptPath}. Write your own there (the part below the --- line is sent as the system prompt).`);
  process.exit(1);
}
const promptFileText = readFileSync(promptPath, "utf8");
const systemPrompt = systemPromptFrom(promptFileText);
const promptSha256 = sha256(promptFileText);

function apiKey() {
  const name = config.apiKeyEnv;
  if (process.env[name]) return process.env[name];
  const envFile = path.join(contentDir, "..", "app", ".env.local");
  if (existsSync(envFile)) {
    const line = readFileSync(envFile, "utf8")
      .split("\n")
      .find((l) => l.startsWith(`${name}=`));
    if (line) return line.slice(name.length + 1).trim();
  }
  console.error(`${name} not found (env or app/.env.local).`);
  process.exit(1);
}

async function articleTextFor(pack) {
  if (articleOverride) return htmlToText(readFileSync(articleOverride, "utf8"), config.articleMaxChars);
  mkdirSync(articleCache, { recursive: true });
  const url = pack.claim.factCheckUrl;
  const base = path.join(articleCache, sha256(url).slice(0, 16));
  if (!existsSync(`${base}.html`)) {
    const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (research; misinfo-shorts content tool)" } });
    if (!res.ok) throw new Error(`fetching ${url} failed: HTTP ${res.status} (save the page and pass --article <file>)`);
    writeFileSync(`${base}.html`, await res.text());
    writeFileSync(`${base}.url`, url + "\n");
  }
  const text = htmlToText(readFileSync(`${base}.html`, "utf8"), config.articleMaxChars);
  writeFileSync(`${base}.txt`, text);
  if (text.length < 800) throw new Error(`article text for ${url} is only ${text.length} chars; check ${base}.html`);
  return text;
}

async function draft(client, pack, articleText) {
  const response = await client.messages.parse({
    model: config.model,
    max_tokens: 16000,
    output_config: { effort: config.effort, format: zodOutputFormat(GeneratedSchema) },
    system: systemPrompt,
    messages: [{ role: "user", content: userPromptFor(pack, articleText) }],
  });
  if (response.stop_reason === "refusal") {
    throw new Error(`model refused (${response.stop_details?.category ?? "no category"}): ${response.stop_details?.explanation ?? ""}`);
  }
  if (!response.parsed_output) throw new Error(`no parsable output (stop_reason ${response.stop_reason})`);
  return { out: response.parsed_output, response };
}

const ids = readdirSync(packsDir)
  .filter((id) => !onlyPack || id === onlyPack)
  .sort();
if (onlyPack && ids.length === 0) {
  console.error(`no pack named ${onlyPack}`);
  process.exit(1);
}

let client = null;
let written = 0;
for (const id of ids) {
  const packDir = path.join(packsDir, id);
  const pack = JSON.parse(readFileSync(path.join(packDir, "pack.json"), "utf8"));
  const isPlaceholder = pack.canonicalScript.trim().startsWith("[PLACEHOLDER]");
  console.log(`── ${id}`);
  if (!isPlaceholder && !force) {
    console.log("   skip: script already written (use --force to redraft)\n");
    continue;
  }
  const articleText = await articleTextFor(pack);
  console.log(`   article: ${articleText.length} chars, sha256 ${sha256(articleText).slice(0, 12)}…`);
  if (dryRun) {
    console.log(`   prompt:  system ${systemPrompt.length} chars (${config.promptVersion}, sha ${promptSha256.slice(0, 12)}…), user ${userPromptFor(pack, articleText).length} chars`);
    console.log(`   model:   ${config.model} via ${config.provider ?? "anthropic"}, effort ${config.effort}`);
    console.log(`   article starts: ${JSON.stringify(articleText.slice(0, 160))}\n`);
    continue;
  }
  client ??= new Anthropic({ apiKey: apiKey(), ...(config.baseURL ? { baseURL: config.baseURL } : {}) });
  let out, response, problems, attempt = 0;
  const usage = { input_tokens: 0, output_tokens: 0 };
  do {
    attempt++;
    ({ out, response } = await draft(client, pack, articleText));
    usage.input_tokens += response.usage.input_tokens;
    usage.output_tokens += response.usage.output_tokens;
    problems = checkLengths(out);
    if (problems.length) console.log(`   attempt ${attempt}/${maxAttempts} rejected: ${problems.join("; ")}`);
  } while (problems.length && attempt < maxAttempts);
  if (problems.length) {
    console.error(`   NOT WRITTEN after ${attempt} attempts:\n   - ${problems.join("\n   - ")}`);
    console.error(`   last script (${wordCount(out.canonicalScript)} words): ${out.canonicalScript}\n`);
    process.exitCode = 1;
    continue;
  }
  const provenance = {
    promptVersion: config.promptVersion,
    promptSha256,
    model: config.model,
    modelServed: response.model,
    effort: config.effort,
    articleUrl: pack.claim.factCheckUrl,
    articleSha256: sha256(articleText),
    generatedAt: new Date().toISOString(),
    requestId: response._request_id ?? null,
    attempts: attempt,
    usage,
  };
  const updated = applyGeneration(pack, out, provenance);
  writeFileSync(path.join(packDir, "pack.json"), JSON.stringify(updated, null, 2) + "\n");
  generateMediaFor(packDir, updated);
  written++;
  console.log(`   written: script ${wordCount(updated.canonicalScript)} words, chat ${wordCount(updated.chatAnswer)} words, ${updated.serp.length} results`);
  console.log(`   served by ${response.model}, attempt ${attempt}, ${usage.input_tokens} in / ${usage.output_tokens} out tokens total\n`);
}

if (!dryRun) {
  console.log(`${written}/${ids.length} packs drafted. Review the text in git, then: npm run validate:packs && npm run sync:packs`);
}
