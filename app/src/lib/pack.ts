import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

// Type mirror of content/schema.ts (kept dependency-free for the app bundle).
export type Verdict = "false" | "mostly-false" | "misleading";
export type SerpStance = "misleading" | "neutral" | "corrective";
export type FeedStance = "filler" | "neutral" | "misleading";
export type FeedPost = {
  id: string;
  kind: "post";
  author: string;
  name: string;
  image: string;
  width: number;
  height: number;
  caption: string;
  likes: number;
  comments: number;
  age: string;
  stance: FeedStance;
};
export type FeedUnit = { id: "unit"; kind: "unit" };
export type FeedItem = FeedPost | FeedUnit;

export type VideoVariant = {
  src: string;
  poster: string;
  durationS: number;
  captionsVtt?: string;
  heygenVideoId?: string;
  predictions?: string[];
  renderedAt?: string;
};

export type PackSource = {
  dataset: string;
  release: string;
  claimText: string;
  label: string;
  originalLabel: string | null;
  factCheckerDomain: string;
  ifcn: boolean;
  datePublished: string | null;
  hydratedAt: string;
};

export type Pack = {
  id: string;
  claim: { text: string; verdict: Verdict; factChecker: string; factCheckUrl: string; source?: PackSource };
  canonicalScript: string;
  query: string;
  queryKeywords: string[];
  renditions: {
    video: {
      src: string;
      poster: string;
      durationS: number;
      captionsVtt?: string;
      activeVariant?: string; // set by resolveVideoSource, not stored in pack.json
      variants?: Partial<Record<VariantName, VideoVariant>>;
    };
    carousel: { cards: string[] };
    infographic: { src: string };
    text: { body: string };
  };
  serp: { id: string; title: string; url: string; snippet: string; stance: SerpStance }[];
  chatAnswer: string;
  feed: FeedItem[];
};

const packsRoot = () => path.join(process.cwd(), "public", "packs");

export function listPackIds(): string[] {
  return readdirSync(packsRoot()).sort();
}

export function loadPack(id: string): Pack {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`invalid pack id: ${id}`);
  const raw = readFileSync(path.join(packsRoot(), id, "pack.json"), "utf8");
  return JSON.parse(raw) as Pack;
}

export const packMediaUrl = (packId: string, rel: string) => `/packs/${packId}/${rel}`;

// Render pipelines in the order "auto" prefers them: full avatar renders first,
// the cheap voice-over-poster render last, before the stock placeholder.
export const VARIANT_ORDER = ["heygen", "replicate", "cheap"] as const;
export type VariantName = (typeof VARIANT_ORDER)[number];

// Flatten the configured video variant into renditions.video. "auto" walks
// VARIANT_ORDER and falls through to the placeholder; explicit choices fall back
// to the placeholder when the variant does not exist.
export function resolveVideoSource(pack: Pack, source: "auto" | VariantName | "placeholder"): Pack {
  const v = pack.renditions.video;
  const name: VariantName | undefined =
    source === "placeholder"
      ? undefined
      : source === "auto"
        ? VARIANT_ORDER.find((n) => v.variants?.[n])
        : v.variants?.[source]
          ? source
          : undefined;
  const pick = name ? v.variants?.[name] : undefined;
  const activeVariant = name ?? "placeholder";
  const video = pick
    ? { ...pick, variants: v.variants, activeVariant }
    : { ...v, activeVariant };
  return { ...pack, renditions: { ...pack.renditions, video } };
}

export function loadPackResolved(id: string, source: "auto" | VariantName | "placeholder"): Pack {
  return resolveVideoSource(loadPack(id), source);
}
