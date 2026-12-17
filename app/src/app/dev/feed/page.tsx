import FeedPreview from "./Preview";
import { TASK_TOPICS } from "@/lib/flow";
import { loadPack } from "@/lib/pack";

export default function DevFeedPage() {
  return <FeedPreview pack={loadPack(TASK_TOPICS[0])} />;
}
