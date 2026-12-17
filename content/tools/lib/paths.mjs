// Where the tools find study content. Real content lives in private/, which git
// ignores. Without private/packs everything falls back to the placeholder
// content in content/demo/, so a fresh clone runs as it is.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const demoDir = path.join(rootDir, "content", "demo");

export function contentSetDir(root, env = {}) {
  if (env.CONTENT_SET === "demo") return path.join(root, "content", "demo");
  const real = path.join(root, "private");
  return existsSync(path.join(real, "packs")) ? real : path.join(root, "content", "demo");
}

export const setDir = contentSetDir(rootDir, process.env);
export const packsDir = path.join(setDir, "packs");
export const feedDir = path.join(setDir, "feed");
