import SerpPreview from "./Preview";
import { TASK_TOPICS } from "@/lib/flow";
import { loadPack } from "@/lib/pack";

export default function DevSerpPage() {
  return <SerpPreview pack={loadPack(TASK_TOPICS[0])} />;
}
