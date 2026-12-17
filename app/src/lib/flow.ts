import { loadTopics } from "./study";

// The topics of the active content set, in its canonical order.
export const TASK_TOPICS: readonly string[] = loadTopics();

// mulberry32 PRNG for a deterministic, participant-seeded shuffle
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function orderForParticipant(participantId: number): string[] {
  const rand = mulberry32(participantId * 2654435761 + 1);
  const order: string[] = [...TASK_TOPICS];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

// Test-mode order: topics with a rendered video variant come first (stable
// TASK_TOPICS order within each group), so demo runs lead with real content.
export function orderForTestRun(hasRenderedVideo: (topic: string) => boolean): string[] {
  const rendered = TASK_TOPICS.filter(hasRenderedVideo);
  const rest = TASK_TOPICS.filter((t) => !hasRenderedVideo(t));
  return [...rendered, ...rest];
}
