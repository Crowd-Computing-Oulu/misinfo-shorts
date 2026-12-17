// Shadow-DOM renderer for a content pack in one of four modalities.
// Reads the same pack.json shape as the app's React ShortsUnit.
// Implemented as a plain-element factory (NOT a custom element) because the
// Custom Elements API is unavailable in Chrome content-script isolated worlds.

type VideoRendition = { src: string; poster: string; durationS: number; captionsVtt?: string };

export type ExtPack = {
  id: string;
  claim: { text: string; verdict: string; factChecker: string; factCheckUrl: string };
  queryKeywords: string[];
  renditions: {
    video: VideoRendition & { variants?: Partial<Record<"heygen" | "replicate" | "cheap", VideoRendition>> };
    carousel: { cards: string[] };
    infographic: { src: string };
    text: { body: string };
  };
};

export type ExtModality = "video" | "carousel" | "infographic" | "text";

export const UNIT_MARKER = "data-misinfo-shorts-unit";

const CSS = `
  :host { all: initial; }
  .unit {
    width: 320px; border-radius: 16px; overflow: hidden; background: #0f0f13; color: #fff;
    font-family: "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    box-shadow: 0 4px 24px rgba(0,0,0,.25); display: block;
  }
  .header {
    display: flex; align-items: center; gap: 8px; padding: 10px 12px;
    font-size: 12.5px; line-height: 1.35; background: #1a1a22; color: #d8d8e0;
  }
  .icon {
    flex: 0 0 auto; width: 18px; height: 18px; border-radius: 50%; background: #3b82f6;
    display: inline-flex; align-items: center; justify-content: center;
    font-size: 11px; font-weight: 700; color: #fff;
  }
  .chip {
    margin-left: auto; flex: 0 0 auto; padding: 1px 8px; border-radius: 999px;
    font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .4px;
    background: #7f1d1d; color: #fecaca;
  }
  .stage { position: relative; width: 100%; aspect-ratio: 9/16; background: #000; }
  video, .slide { width: 100%; height: 100%; object-fit: cover; display: block; }
  .unmute {
    position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%);
    background: rgba(0,0,0,.65); color: #fff; border: 1px solid rgba(255,255,255,.4);
    border-radius: 999px; padding: 8px 16px; font-size: 13px; cursor: pointer;
  }
  .nav {
    position: absolute; top: 50%; transform: translateY(-50%); background: rgba(0,0,0,.55);
    color: #fff; border: 0; border-radius: 50%; width: 36px; height: 36px; font-size: 18px; cursor: pointer;
  }
  .prev { left: 8px; } .next { right: 8px; }
  .textBody {
    padding: 18px 16px; font-size: 14.5px; line-height: 1.55; color: #eaeaf0;
    background: #16161d; border-left: 3px solid #3b82f6;
  }
  .footer {
    display: flex; justify-content: space-between; align-items: center;
    padding: 9px 12px; font-size: 12px; background: #1a1a22;
  }
  .footer a { color: #8ab4f8; text-decoration: none; }
  .footer a:hover { text-decoration: underline; }
  .source { color: #9aa0a6; }
`;

export function createShortsUnit(pack: ExtPack, baseUrl: string, modality: ExtModality): HTMLElement {
  const host = document.createElement("div");
  host.setAttribute(UNIT_MARKER, pack.id);
  host.style.margin = "0 0 20px";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>${CSS}</style><div class="unit">
    <div class="header">
      <span class="icon">✓</span>
      <span>Readers flagged claims on this topic · Fact-check from ${pack.claim.factChecker}</span>
      <span class="chip">${pack.claim.verdict.replace("-", " ")}</span>
    </div>
    <div class="stage" id="stage"></div>
    <div class="footer">
      <a href="${pack.claim.factCheckUrl}" target="_blank" rel="noreferrer">Why am I seeing this?</a>
      <span class="source">${pack.claim.factChecker}</span>
    </div>
  </div>`;

  const media = (rel: string) => `${baseUrl}/${rel}`;
  const stage = root.getElementById("stage") as HTMLElement;
  const r = pack.renditions;
  // Prefer a rendered variant (heygen, then replicate, then cheap) over the placeholder.
  const video = r.video.variants?.heygen ?? r.video.variants?.replicate ?? r.video.variants?.cheap ?? r.video;

  if (modality === "video") {
    const v = document.createElement("video");
    v.src = media(video.src);
    v.poster = media(video.poster);
    v.autoplay = true;
    v.muted = true;
    v.playsInline = true;
    if (video.captionsVtt) {
      const track = document.createElement("track");
      track.kind = "captions";
      track.srclang = "en";
      track.default = true;
      track.src = media(video.captionsVtt);
      v.appendChild(track);
    }
    stage.appendChild(v);
    const btn = document.createElement("button");
    btn.className = "unmute";
    btn.textContent = "🔊 Tap to unmute";
    btn.onclick = () => {
      v.muted = false;
      btn.remove();
    };
    stage.appendChild(btn);
  } else if (modality === "carousel") {
    let cardIndex = 0;
    const img = document.createElement("img");
    img.className = "slide";
    const show = () => (img.src = media(r.carousel.cards[cardIndex]));
    show();
    stage.appendChild(img);
    const mk = (cls: string, text: string, delta: number) => {
      const b = document.createElement("button");
      b.className = `nav ${cls}`;
      b.textContent = text;
      b.onclick = () => {
        cardIndex = Math.max(0, Math.min(r.carousel.cards.length - 1, cardIndex + delta));
        show();
      };
      stage.appendChild(b);
    };
    mk("prev", "‹", -1);
    mk("next", "›", 1);
  } else if (modality === "infographic") {
    const img = document.createElement("img");
    img.className = "slide";
    img.src = media(r.infographic.src);
    stage.appendChild(img);
  } else {
    stage.outerHTML = `<div class="textBody">${r.text.body}</div>`;
  }

  return host;
}
