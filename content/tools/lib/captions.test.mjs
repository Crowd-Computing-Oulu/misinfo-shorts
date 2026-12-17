import { test } from "node:test";
import assert from "node:assert/strict";
import { splitSentences, sentenceCues, toVtt, toAss, vttTime, assTime } from "./captions.mjs";

test("splitSentences keeps domain names intact and splits on terminator + space", () => {
  assert.deepEqual(splitSentences("Read FactCheck.org today. It helps! Really?"), ["Read FactCheck.org today.", "It helps!", "Really?"]);
});

// Fake alignment: each character takes 0.1 s, back to back.
const align = (text) => ({
  characters: [...text],
  character_start_times_seconds: [...text].map((_, i) => i * 0.1),
  character_end_times_seconds: [...text].map((_, i) => (i + 1) * 0.1),
});

test("sentenceCues maps each sentence to the times of its first and last character", () => {
  const text = "One two. Three four!";
  const cues = sentenceCues(text, align(text));
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text, "One two.");
  assert.ok(Math.abs(cues[0].start - 0) < 1e-9);
  assert.ok(Math.abs(cues[0].end - 0.8) < 1e-9); // 8 chars
  assert.equal(cues[1].text, "Three four!");
  assert.ok(Math.abs(cues[1].start - 0.9) < 1e-9); // after the space
  assert.ok(Math.abs(cues[1].end - 2.0) < 1e-9);
});

test("sentenceCues throws when the alignment text does not contain the script", () => {
  assert.throws(() => sentenceCues("Hello there.", align("Something else.")), /not found/);
});

test("time formatting", () => {
  assert.equal(vttTime(0), "00:00:00.000");
  assert.equal(vttTime(61.2345), "00:01:01.235");
  assert.equal(assTime(0), "0:00:00.00");
  assert.equal(assTime(61.2345), "0:01:01.23");
});

test("toVtt and toAss emit one cue per sentence", () => {
  const cues = [{ text: "A.", start: 0, end: 1 }, { text: "B {x}.", start: 1, end: 2.5 }];
  const vtt = toVtt(cues);
  assert.ok(vtt.startsWith("WEBVTT\n"));
  assert.ok(vtt.includes("00:00:01.000 --> 00:00:02.500\nB {x}."));
  const ass = toAss(cues);
  assert.ok(ass.includes("PlayResX: 1080"));
  assert.ok(ass.includes("Dialogue: 0,0:00:00.00,0:00:01.00,Caption,,0,0,0,,A."));
  assert.ok(ass.includes("B (x)."), "braces are neutralised so libass does not read them as override tags");
});
