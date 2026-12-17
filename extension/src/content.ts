import { createShortsUnit, UNIT_MARKER, type ExtModality, type ExtPack } from "./shorts-unit";

const MIN_KEYWORD_HITS = 2;

async function loadPacks(): Promise<ExtPack[]> {
  const index = (await (await fetch(chrome.runtime.getURL("packs/index.json"))).json()) as { packs: string[] };
  return Promise.all(
    index.packs.map(async (id) => (await (await fetch(chrome.runtime.getURL(`packs/${id}/pack.json`))).json()) as ExtPack)
  );
}

function bestMatch(packs: ExtPack[], query: string): ExtPack | null {
  const q = query.toLowerCase();
  let best: { pack: ExtPack; hits: number } | null = null;
  for (const pack of packs) {
    const hits = pack.queryKeywords.filter((k) => q.includes(k.toLowerCase())).length;
    if (hits >= MIN_KEYWORD_HITS && (!best || hits > best.hits)) best = { pack, hits };
  }
  return best?.pack ?? null;
}

async function main() {
  const query = new URLSearchParams(location.search).get("q");
  if (!query) return;

  const packs = await loadPacks();
  const pack = bestMatch(packs, query);
  if (!pack) return;

  const anchor = document.getElementById("search") ?? document.getElementById("center_col");
  if (!anchor || document.querySelector(`[${UNIT_MARKER}]`)) return;

  const { modality = "video" } = (await chrome.storage.local.get("modality")) as { modality?: ExtModality };

  const unit = createShortsUnit(pack, chrome.runtime.getURL(`packs/${pack.id}`), modality);
  anchor.parentElement?.insertBefore(unit, anchor);
}

main().catch(() => {
  // never break the host page
});
