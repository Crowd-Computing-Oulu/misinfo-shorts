// Sentence-level caption cues from ElevenLabs character alignment, plus ASS
// (for burning in with ffmpeg) and WebVTT (for the <track> sidecar) writers.
// Pure functions, unit-tested.

// Split only where a terminator is followed by whitespace or end of text, so
// domain-like tokens ("FactCheck.org") stay inside their sentence. Same rule as
// render-replicate.mjs.
export function splitSentences(script) {
  return String(script ?? "")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// alignment = { characters: string[], character_start_times_seconds: number[],
// character_end_times_seconds: number[] } for exactly the text that was spoken.
// Returns [{ text, start, end }] with one cue per sentence.
export function sentenceCues(script, alignment) {
  const chars = alignment.characters;
  const starts = alignment.character_start_times_seconds;
  const ends = alignment.character_end_times_seconds;
  const spoken = chars.join("");
  const cues = [];
  let cursor = 0;
  for (const sentence of splitSentences(script)) {
    const at = spoken.indexOf(sentence, cursor);
    if (at < 0) throw new Error(`sentence not found in alignment text: "${sentence.slice(0, 40)}"`);
    const last = at + sentence.length - 1;
    cues.push({ text: sentence, start: starts[at], end: ends[last] });
    cursor = last + 1;
  }
  return cues;
}

const pad = (n, w = 2) => String(n).padStart(w, "0");

export function vttTime(s) {
  const ms = Math.round(s * 1000);
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor((ms % 3600000) / 60000))}:${pad(Math.floor((ms % 60000) / 1000))}.${pad(ms % 1000, 3)}`;
}

export function assTime(s) {
  const cs = Math.round(s * 100);
  return `${Math.floor(cs / 360000)}:${pad(Math.floor((cs % 360000) / 6000))}:${pad(Math.floor((cs % 6000) / 100))}.${pad(cs % 100)}`;
}

export function toVtt(cues) {
  return ["WEBVTT", "", ...cues.flatMap((c, i) => [String(i + 1), `${vttTime(c.start)} --> ${vttTime(c.end)}`, c.text, ""])].join("\n");
}

// Bottom-third, large, white with a black outline, wraps automatically. Sized
// for a 1080x1920 canvas; libass scales it to whatever frame ffmpeg renders.
export function toAss(cues, { fontName = "Helvetica", fontSize = 58, marginV = 300 } = {}) {
  const esc = (t) => t.replace(/\\/g, "\\\\").replace(/\{/g, "(").replace(/\}/g, ")").replace(/\n/g, " ");
  return [
    "[Script Info]",
    "ScriptType: v4.00+",
    "PlayResX: 1080",
    "PlayResY: 1920",
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Caption,${fontName},${fontSize},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,5,0,2,80,80,${marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...cues.map((c) => `Dialogue: 0,${assTime(c.start)},${assTime(c.end)},Caption,,0,0,0,,${esc(c.text)}`),
    "",
  ].join("\n");
}
