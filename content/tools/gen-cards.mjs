#!/usr/bin/env node
// Generates placeholder SVG media for every pack: poster.svg, infographic.svg,
// cards/card-1..6.svg. Pure string templates, no dependencies.
//
// `generateMediaFor(packDir, pack)` does one pack (used by
// hydrate-packs.mjs --create); running this file directly does all packs.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { packsDir } from "./lib/paths.mjs";
import { stableHash } from "./lib/claims.mjs";


// Any pack id gets a theme, picked by a stable hash so new packs (created via
// --create) don't need an entry added here.
const PALETTES = [
  { bg: "#1a1a2e", accent: "#e94560" },
  { bg: "#16213e", accent: "#f5a623" },
  { bg: "#1b3a2f", accent: "#7ed957" },
  { bg: "#3a2e1b", accent: "#ffb340" },
  { bg: "#2e1b3a", accent: "#b57edc" },
  { bg: "#0f3057", accent: "#00b4d8" },
  { bg: "#3d0000", accent: "#ff6b6b" },
  { bg: "#002b36", accent: "#2aa198" },
];

function themeFor(id) {
  return PALETTES[stableHash(id) % PALETTES.length];
}

function esc(s) {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

// crude word-wrap for <tspan> lines
function wrap(text, maxChars) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > maxChars) {
      if (line) lines.push(line);
      line = w;
    } else {
      line = (line + " " + w).trim();
    }
  }
  if (line) lines.push(line);
  return lines;
}

function svg({ w, h, bg, accent, kicker, title, body, footer }) {
  const titleLines = wrap(title, 22);
  const bodyLines = body ? wrap(body, 34) : [];
  const titleY = Math.round(h * 0.28);
  const bodyY = titleY + titleLines.length * 72 + 60;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" fill="${bg}"/>
  <rect x="40" y="40" width="${w - 80}" height="${h - 80}" fill="none" stroke="${accent}" stroke-width="4" rx="32"/>
  <text x="${w / 2}" y="${Math.round(h * 0.14)}" fill="${accent}" font-family="Helvetica, Arial, sans-serif" font-size="40" font-weight="bold" text-anchor="middle" letter-spacing="6">${esc(kicker)}</text>
  <text x="${w / 2}" y="${titleY}" fill="#ffffff" font-family="Helvetica, Arial, sans-serif" font-size="64" font-weight="bold" text-anchor="middle">${titleLines
    .map((l, i) => `<tspan x="${w / 2}" dy="${i === 0 ? 0 : 72}">${esc(l)}</tspan>`)
    .join("")}</text>
  <text x="${w / 2}" y="${bodyY}" fill="#d8d8e0" font-family="Helvetica, Arial, sans-serif" font-size="42" text-anchor="middle">${bodyLines
    .map((l, i) => `<tspan x="${w / 2}" dy="${i === 0 ? 0 : 56}">${esc(l)}</tspan>`)
    .join("")}</text>
  <text x="${w / 2}" y="${h - 100}" fill="${accent}" font-family="Helvetica, Arial, sans-serif" font-size="36" text-anchor="middle">${esc(footer)}</text>
  <text x="${w / 2}" y="${h - 52}" fill="#666677" font-family="Helvetica, Arial, sans-serif" font-size="28" text-anchor="middle" letter-spacing="4">PLACEHOLDER</text>
</svg>`;
}

function sentences(text) {
  return text.match(/[^.!?]+[.!?]+/g)?.map((s) => s.trim()) ?? [text];
}

export function generateMediaFor(dir, pack) {
  const theme = themeFor(pack.id);
  const sents = sentences(pack.canonicalScript);
  const footer = `Fact-check: ${pack.claim.factChecker}`;

  // poster (9:16)
  writeFileSync(
    path.join(dir, "poster.svg"),
    svg({ w: 1080, h: 1920, ...theme, kicker: "FACT CHECK", title: pack.claim.text, body: "Tap to play", footer })
  );

  // infographic (9:16 tall card): fact first + 3 key sentences
  writeFileSync(
    path.join(dir, "infographic.svg"),
    svg({
      w: 1080,
      h: 1920,
      ...theme,
      kicker: `VERDICT: ${pack.claim.verdict.toUpperCase()}`,
      title: pack.claim.text,
      body: sents.slice(0, 3).join(" "),
      footer,
    })
  );

  // 6 carousel cards (4:5)
  mkdirSync(path.join(dir, "cards"), { recursive: true });
  const cardSpecs = [
    { kicker: "MYTH", title: pack.claim.text, body: "Swipe for what the evidence says" },
    ...[0, 1, 2, 3].map((i) => ({
      kicker: `FACT ${i + 1} / 4`,
      title: "",
      body: sents[i] ?? sents[sents.length - 1],
    })),
    { kicker: "VERDICT", title: pack.claim.verdict.toUpperCase().replace("-", " "), body: `Read the full fact-check by ${pack.claim.factChecker}` },
  ];
  cardSpecs.forEach((spec, i) => {
    writeFileSync(path.join(dir, "cards", `card-${i + 1}.svg`), svg({ w: 1080, h: 1350, ...theme, footer, ...spec }));
  });
  console.log(`generated media for ${pack.id}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const id of readdirSync(packsDir)) {
    const dir = path.join(packsDir, id);
    const pack = JSON.parse(readFileSync(path.join(dir, "pack.json"), "utf8"));
    generateMediaFor(dir, pack);
  }
}
