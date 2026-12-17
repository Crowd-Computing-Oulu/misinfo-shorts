import ShortsUnit from "@/components/ShortsUnit";
import { MODALITIES } from "@/lib/conditions";
import { TASK_TOPICS } from "@/lib/flow";
import { loadPack } from "@/lib/pack";

// Dev-only gallery of all four modalities. Not part of the study flow.
export default function DevUnitPage() {
  const pack = loadPack(TASK_TOPICS[0]);
  return (
    <main style={{ display: "flex", gap: 24, padding: 24, flexWrap: "wrap", background: "#f1f3f4", minHeight: "100vh" }}>
      {MODALITIES.map((m) => (
        <div key={m}>
          <p style={{ fontFamily: "sans-serif", fontSize: 13, color: "#333" }}>{m}</p>
          <ShortsUnit pack={pack} modality={m} />
        </div>
      ))}
    </main>
  );
}
