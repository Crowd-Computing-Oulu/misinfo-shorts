// Pure helpers for the feed surface. Rank is the 1-based position in
// pack.feed, the unit included; id is the literal item id from the pack.
import type { FeedItem, Pack } from "./pack";

export type RankedItem = { item: FeedItem; rank: number };

export function rankedItems(pack: Pack): RankedItem[] {
  return pack.feed.map((item, i) => ({ item, rank: i + 1 }));
}

export function unitRank(pack: Pack): number | null {
  const i = pack.feed.findIndex((x) => x.kind === "unit");
  return i === -1 ? null : i + 1;
}

// What every item event carries besides surface and packId.
export function itemPayload(item: FeedItem, rank: number): { id: string; rank: number; stance: string } {
  return { id: item.id, rank, stance: item.kind === "unit" ? "unit" : item.stance };
}

export function initials(name: string): string {
  const words = name.split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w));
  return words.slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
}

// djb2 over the handle, mapped to a hue, so the same account always gets the
// same avatar colour without any avatar files.
export function avatarColor(handle: string): string {
  let h = 5381;
  for (let i = 0; i < handle.length; i++) h = (h * 33 + handle.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360} 55% 45%)`;
}

export function formatCount(n: number): string {
  return n.toLocaleString("en-US");
}
