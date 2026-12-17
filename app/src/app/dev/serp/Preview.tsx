"use client";

import Serp from "@/components/Serp";
import type { Pack } from "@/lib/pack";

export default function SerpPreview({ pack }: { pack: Pack }) {
  return <Serp pack={pack} modality="video" onComplete={() => alert("task complete")} />;
}
