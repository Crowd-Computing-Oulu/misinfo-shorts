import ChatPreview from "./Preview";
import { TASK_TOPICS } from "@/lib/flow";
import { loadPack } from "@/lib/pack";

export default function DevChatPage() {
  return <ChatPreview pack={loadPack(TASK_TOPICS[0])} />;
}
