import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { contentSetDir } from "./paths.mjs";
import { topicOrder } from "./sync.mjs";

test("placeholder content is used until private/packs exists, and CONTENT_SET=demo forces it", () => {
  const root = mkdtempSync(path.join(tmpdir(), "paths-"));
  const demo = path.join(root, "content", "demo");
  assert.equal(contentSetDir(root), demo);
  mkdirSync(path.join(root, "private"));
  assert.equal(contentSetDir(root), demo);
  mkdirSync(path.join(root, "private", "packs"));
  assert.equal(contentSetDir(root), path.join(root, "private"));
  assert.equal(contentSetDir(root, { CONTENT_SET: "demo" }), demo);
});

test("topicOrder follows topics.json, falls back to the given order, and rejects a mismatch", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "topics-"));
  assert.deepEqual(topicOrder(dir, ["a", "b"]), ["a", "b"]);
  writeFileSync(path.join(dir, "topics.json"), '["b", "a"]');
  assert.deepEqual(topicOrder(dir, ["a", "b"]), ["b", "a"]);
  assert.throws(() => topicOrder(dir, ["a", "c"]), /must list every pack once/);
});
