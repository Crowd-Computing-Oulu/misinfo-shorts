#!/usr/bin/env node
// Downloads 10 s placeholder videos (test-videos.co.uk sample clips, CC-licensed)
// into each pack. The ShortsUnit crops them into its 9:16 frame with CSS.
// Swap this script for render-heygen.mjs when producing real content.
//
// `fetchPlaceholderFor(packDir, index)` fetches one pack's clip, picked from
// SOURCES by `index` (hydrate-packs.mjs --create passes stableHash(id) so the
// choice is stable per pack id). Running this file directly does every pack
// dir lacking a video.mp4, round-robin by sorted directory order.
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { packsDir } from "./lib/paths.mjs";
import { readdirSync } from "node:fs";

const BASE = "https://test-videos.co.uk/vids";
const SOURCES = [
  `${BASE}/bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_1MB.mp4`,
  `${BASE}/sintel/mp4/h264/360/Sintel_360_10s_1MB.mp4`,
  `${BASE}/jellyfish/mp4/h264/360/Jellyfish_360_10s_1MB.mp4`,
  `${BASE}/bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_2MB.mp4`,
];

export function fetchPlaceholderFor(packDir, index) {
  const url = SOURCES[((index % SOURCES.length) + SOURCES.length) % SOURCES.length];
  const dest = path.join(packDir, "video.mp4");
  if (existsSync(dest)) {
    console.log(`skip ${path.basename(packDir)} (video.mp4 exists)`);
    return url;
  }
  console.log(`fetch ${path.basename(packDir)} <- ${url}`);
  execFileSync("curl", ["-fsSL", "--retry", "3", "-o", dest, url], { stdio: "inherit" });
  return url;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const ids = readdirSync(packsDir).sort();
  ids.forEach((id, i) => fetchPlaceholderFor(path.join(packsDir, id), i));
  console.log("placeholder videos ready");
}
