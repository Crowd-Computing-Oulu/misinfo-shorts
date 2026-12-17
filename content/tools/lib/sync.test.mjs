import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { syncPacks } from "./sync.mjs";

function tree(root, files) {
  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(root, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, body);
  }
}

test("syncPacks mirrors the source: copies current packs and removes packs the source no longer has", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sync-"));
  const src = path.join(dir, "content", "packs");
  const app = path.join(dir, "app", "public", "packs");
  const ext = path.join(dir, "extension", "packs");
  tree(src, { "keep/pack.json": "{}", "fresh/pack.json": "{}" });
  // one stale pack in each target, plus an out-of-date file inside a kept pack
  tree(app, { "keep/pack.json": "old", "keep/feed/101.jpg": "gone from the source", "stale-a/pack.json": "{}" });
  tree(ext, { "keep/pack.json": "old", "stale-b/pack.json": "{}", "index.json": "[]" });

  const ids = syncPacks(src, [app, ext]);

  assert.deepEqual(ids, ["fresh", "keep"]);
  for (const dest of [app, ext]) {
    assert.deepEqual(readdirSync(dest).filter((n) => n !== "index.json").sort(), ["fresh", "keep"]);
    assert.equal(readFileSync(path.join(dest, "keep", "pack.json"), "utf8"), "{}");
  }
  assert.equal(existsSync(path.join(app, "keep", "feed", "101.jpg")), false, "a file the source dropped is removed");
  assert.equal(existsSync(path.join(app, "stale-a")), false);
  assert.equal(existsSync(path.join(ext, "stale-b")), false);
});

test("syncPacks writes the extension index from the source ids", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sync-"));
  const src = path.join(dir, "content", "packs");
  const ext = path.join(dir, "extension", "packs");
  tree(src, { "b/pack.json": "{}", "a/pack.json": "{}" });

  syncPacks(src, [ext], { indexIn: ext });

  assert.deepEqual(JSON.parse(readFileSync(path.join(ext, "index.json"), "utf8")), { packs: ["a", "b"] });
});

test("syncPacks leaves feed/ out of a withoutFeed target, removes an old one there, and keeps it elsewhere", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sync-"));
  const src = path.join(dir, "content", "packs");
  const app = path.join(dir, "app", "public", "packs");
  const ext = path.join(dir, "extension", "packs");
  tree(src, { "a/pack.json": "{}", "a/feed/f01.jpg": "jpg", "a/cards/1.svg": "svg", "b/pack.json": "{}" });
  // an old feed folder in the extension copy, from a sync before this rule
  tree(ext, { "a/feed/101.jpg": "old" });

  syncPacks(src, [app, ext], { indexIn: ext, withoutFeed: [ext] });

  assert.equal(readFileSync(path.join(app, "a", "feed", "f01.jpg"), "utf8"), "jpg");
  assert.equal(existsSync(path.join(ext, "a", "feed")), false);
  assert.equal(readFileSync(path.join(ext, "a", "cards", "1.svg"), "utf8"), "svg");
  assert.equal(readFileSync(path.join(ext, "a", "pack.json"), "utf8"), "{}");
  assert.deepEqual(readdirSync(path.join(ext, "b")), ["pack.json"]);
});
