"use client";

import { useRouter } from "next/navigation";
import type { Pack } from "@/lib/pack";
import type { Modality, Surface } from "@/lib/conditions";
import Serp from "./Serp";
import Chat from "./Chat";
import Feed from "./Feed";

export default function TaskRunner({
  pack,
  surface,
  modality,
  nextUrl,
}: {
  pack: Pack;
  surface: Surface;
  modality: Modality;
  nextUrl: string;
}) {
  const router = useRouter();
  const onComplete = () => router.push(nextUrl);
  const props = { pack, modality, onComplete };
  if (surface === "serp") return <Serp {...props} />;
  if (surface === "chat") return <Chat {...props} />;
  if (surface === "feed") return <Feed {...props} />;
  // A new surface in SURFACES fails to compile here until it gets a branch.
  const exhaustive: never = surface;
  throw new Error(`unknown surface ${exhaustive}`);
}
