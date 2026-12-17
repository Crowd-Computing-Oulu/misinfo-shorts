"use client";

import Chat from "@/components/Chat";
import type { Pack } from "@/lib/pack";

export default function ChatPreview({ pack }: { pack: Pack }) {
  return <Chat pack={pack} modality="carousel" onComplete={() => alert("task complete")} />;
}
