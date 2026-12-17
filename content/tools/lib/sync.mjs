// Mirror the content set's packs into the gitignored copies the app and the extension
// serve. A target ends up identical to the source. Current packs are copied
// over, and packs the source no longer has are deleted. Railway runs the same
// sync on a fresh checkout, so this keeps a laptop equal to the image.
//
// A target listed in withoutFeed gets no <pack>/feed/ folder, and an old one
// is removed. The extension ignores pack.feed, so its copy carries no filler
// photos.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

export function syncPacks(src, targets, { indexIn, withoutFeed = [] } = {}) {
  const ids = readdirSync(src)
    .filter((n) => statSync(path.join(src, n)).isDirectory())
    .sort();
  const noFeed = new Set(withoutFeed.map((t) => path.resolve(t)));
  const feedDirs = new Set(ids.map((id) => path.resolve(src, id, "feed")));
  for (const dest of targets) {
    mkdirSync(dest, { recursive: true });
    for (const name of readdirSync(dest)) {
      const full = path.join(dest, name);
      // Every pack folder is removed and copied fresh, so a file the source
      // dropped (an old feed photo) does not linger in the copy.
      if (statSync(full).isDirectory()) rmSync(full, { recursive: true, force: true });
    }
    const skipFeed = noFeed.has(path.resolve(dest));
    cpSync(src, dest, {
      recursive: true,
      filter: (from) => !(skipFeed && feedDirs.has(path.resolve(from))),
    });
    if (skipFeed) {
      for (const id of ids) {
        const stale = path.join(dest, id, "feed");
        if (existsSync(stale)) rmSync(stale, { recursive: true, force: true });
      }
    }
  }
  if (indexIn) writeFileSync(path.join(indexIn, "index.json"), JSON.stringify({ packs: ids }, null, 2));
  return ids;
}

// The task topics in canonical order, from the set's topics.json. It must name
// every pack once. Without the file the order is alphabetical.
export function topicOrder(setDir, ids) {
  const file = path.join(setDir, "topics.json");
  if (!existsSync(file)) return ids;
  const topics = JSON.parse(readFileSync(file, "utf8"));
  if (JSON.stringify([...topics].sort()) !== JSON.stringify([...ids].sort())) {
    throw new Error(`${file} must list every pack once (packs on disk are ${ids.join(", ")})`);
  }
  return topics;
}
