"use client";

import Feed from "@/components/Feed";
import type { Pack } from "@/lib/pack";

export default function FeedPreview({ pack }: { pack: Pack }) {
  return <Feed pack={pack} modality="video" onComplete={() => alert("task complete")} />;
}
