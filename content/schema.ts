import { z } from "zod";

export const SURFACES = ["serp", "chat", "feed"] as const;
export const MODALITIES = ["video", "carousel", "infographic", "text"] as const;
export type Surface = (typeof SURFACES)[number];
export type Modality = (typeof MODALITIES)[number];

export const VideoVariantSchema = z.object({
  src: z.string(),
  poster: z.string(),
  durationS: z.number().positive(),
  captionsVtt: z.string().optional(), // WebVTT sidecar, rendered as a <track>; leave out when captions are burned in
  heygenVideoId: z.string().optional(),
  predictions: z.array(z.string()).optional(), // replicate prediction ids
  voiceId: z.string().optional(), // cheap pipeline: ElevenLabs voice
  ttsModel: z.string().optional(), // cheap pipeline: ElevenLabs model
  renderedAt: z.string().optional(),
});

// One item of pack.feed. Posts are set dressing; the study's content is the
// single unit item, whose position in the array is the intervention's rank.
export const FEED_STANCES = ["filler", "neutral", "misleading"] as const;

export const FeedPostSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  kind: z.literal("post"),
  author: z.string().min(1), // handle, shown as @author
  name: z.string().min(1), // display name
  image: z.string(), // relative to the pack folder, feed/<pool id>.jpg
  width: z.number().int().positive(), // photo size in pixels, shown at this ratio
  height: z.number().int().positive(),
  caption: z.string(),
  likes: z.number().int().nonnegative(),
  comments: z.number().int().nonnegative(),
  age: z.string().min(1), // "2h", "1d"
  stance: z.enum(FEED_STANCES), // only "filler" is produced today; the rest are reserved
});

export const FeedUnitSchema = z.object({
  id: z.literal("unit"),
  kind: z.literal("unit"),
});

export const FeedItemSchema = z.discriminatedUnion("kind", [FeedPostSchema, FeedUnitSchema]);
export type FeedItem = z.infer<typeof FeedItemSchema>;

export const PackSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  claim: z.object({
    text: z.string(),
    verdict: z.enum(["false", "mostly-false", "misleading"]),
    factChecker: z.string(),
    factCheckUrl: z.string().url(),
    // provenance written by content/tools/hydrate-packs.mjs
    source: z
      .object({
        dataset: z.string(),
        release: z.string(),
        claimText: z.string(),
        label: z.string(),
        originalLabel: z.string().nullable(),
        factCheckerDomain: z.string(),
        ifcn: z.boolean(),
        datePublished: z.string().nullable(),
        hydratedAt: z.string(),
      })
      .optional(),
  }),
  canonicalScript: z.string(),
  query: z.string(),
  queryKeywords: z.array(z.string()).min(2),
  renditions: z.object({
    video: z.object({
      // base fields point at the placeholder; real renders live in variants
      src: z.string(),
      poster: z.string(),
      durationS: z.number().positive(),
      variants: z
        .object({
          heygen: VideoVariantSchema.optional(),
          replicate: VideoVariantSchema.optional(),
          cheap: VideoVariantSchema.optional(), // voice-over-poster render, content/tools/render-cheap.mjs
        })
        .optional(),
    }),
    carousel: z.object({ cards: z.array(z.string()).min(5).max(8) }),
    infographic: z.object({ src: z.string() }),
    text: z.object({ body: z.string() }),
  }),
  serp: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z0-9-]+$/), // logged with every click and impression
        title: z.string(),
        url: z.string(),
        snippet: z.string(),
        stance: z.enum(["misleading", "neutral", "corrective"]),
      })
    )
    .min(6),
  chatAnswer: z.string(),
  // the feed surface, top to bottom; validate.mjs checks for exactly one unit
  feed: z.array(FeedItemSchema).min(8),
  // provenance of the generated stimulus text, written by content/tools/write-script.mjs
  generation: z
    .object({
      promptVersion: z.string(),
      promptSha256: z.string(),
      model: z.string(), // model id requested
      modelServed: z.string(), // model id the API reported back
      effort: z.string(),
      articleUrl: z.string(),
      articleSha256: z.string(), // hash of the cleaned article text the model saw
      generatedAt: z.string(),
      requestId: z.string().nullable().optional(),
      attempts: z.number().int().positive().optional(), // resamples until the length bands were met
      usage: z.record(z.string(), z.number()).optional(),
    })
    .optional(),
});

export type Pack = z.infer<typeof PackSchema>;
