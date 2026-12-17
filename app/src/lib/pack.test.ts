import { describe, it, expect } from "vitest";
import { resolveVideoSource, type Pack } from "./pack";

const base = (variants?: Pack["renditions"]["video"]["variants"]): Pack =>
  ({
    id: "t",
    claim: { text: "c", verdict: "false", factChecker: "F", factCheckUrl: "https://x.test/f" },
    canonicalScript: "s",
    query: "q",
    queryKeywords: ["a", "b"],
    renditions: {
      video: { src: "video.mp4", poster: "poster.svg", durationS: 10, variants },
      carousel: { cards: ["c1"] },
      infographic: { src: "i.svg" },
      text: { body: "b" },
    },
    serp: [],
    chatAnswer: "a",
  }) as unknown as Pack;

const hey = { src: "video-heygen.mp4", poster: "poster-heygen.jpg", durationS: 48 };
const rep = { src: "video-replicate.mp4", poster: "poster-replicate.jpg", durationS: 52, captionsVtt: "captions-replicate.vtt" };
const cheap = { src: "video-cheap.mp4", poster: "poster-cheap.jpg", durationS: 41 }; // captions burned in, so no track

describe("resolveVideoSource", () => {
  it("auto prefers heygen, then replicate, then cheap, then placeholder", () => {
    expect(resolveVideoSource(base({ heygen: hey, replicate: rep, cheap }), "auto").renditions.video.src).toBe("video-heygen.mp4");
    expect(resolveVideoSource(base({ replicate: rep, cheap }), "auto").renditions.video.src).toBe("video-replicate.mp4");
    expect(resolveVideoSource(base({ cheap }), "auto").renditions.video.src).toBe("video-cheap.mp4");
    expect(resolveVideoSource(base({ cheap }), "auto").renditions.video.activeVariant).toBe("cheap");
    expect(resolveVideoSource(base(), "auto").renditions.video.src).toBe("video.mp4");
  });

  it("cheap can be chosen explicitly and falls back like the others", () => {
    expect(resolveVideoSource(base({ cheap }), "cheap").renditions.video.activeVariant).toBe("cheap");
    expect(resolveVideoSource(base({ cheap }), "cheap").renditions.video.captionsVtt).toBeUndefined();
    expect(resolveVideoSource(base({ heygen: hey }), "cheap").renditions.video.activeVariant).toBe("placeholder");
  });

  it("explicit choice falls back to placeholder when missing", () => {
    const resolved = resolveVideoSource(base({ replicate: rep }), "heygen");
    expect(resolved.renditions.video.src).toBe("video.mp4");
    expect(resolved.renditions.video.activeVariant).toBe("placeholder");
  });

  it("placeholder always serves base files and captions come from the variant", () => {
    const both = base({ heygen: hey, replicate: rep });
    expect(resolveVideoSource(both, "placeholder").renditions.video.src).toBe("video.mp4");
    const r = resolveVideoSource(both, "replicate").renditions.video;
    expect(r.captionsVtt).toBe("captions-replicate.vtt");
    expect(r.activeVariant).toBe("replicate");
  });
});
