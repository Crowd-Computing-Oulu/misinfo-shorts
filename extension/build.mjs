#!/usr/bin/env node
// Builds the extension into dist/: bundles TS, copies manifest, popup and packs.
// Run `npm run sync:packs` at the repo root first if packs/ is missing.
import { build } from "esbuild";
import { cpSync, mkdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, "dist");
mkdirSync(dist, { recursive: true });

if (!existsSync(path.join(root, "packs", "index.json"))) {
  console.error("packs/ missing — run `npm run sync:packs` at the repo root first");
  process.exit(1);
}

await build({
  entryPoints: [path.join(root, "src", "content.ts"), path.join(root, "src", "popup.ts")],
  bundle: true,
  outdir: dist,
  format: "iife",
  target: "chrome120",
  logLevel: "info",
});

cpSync(path.join(root, "manifest.json"), path.join(dist, "manifest.json"));
cpSync(path.join(root, "src", "popup.html"), path.join(dist, "popup.html"));
cpSync(path.join(root, "packs"), path.join(dist, "packs"), { recursive: true });
console.log("extension built to extension/dist — load it via chrome://extensions → Load unpacked");
