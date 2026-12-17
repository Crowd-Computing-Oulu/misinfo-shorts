import { redirect } from "next/navigation";
import { currentParticipant } from "@/lib/participant-server";
import { TASK_TOPICS } from "@/lib/flow";
import { loadPack } from "@/lib/pack";
import DebriefActions from "@/components/DebriefActions";
import TestBanner from "@/components/TestBanner";
import styles from "@/components/flow.module.css";

export const dynamic = "force-dynamic";

export default async function DebriefPage() {
  const participant = await currentParticipant();
  if (!participant) redirect("/");

  const packs = TASK_TOPICS.map((id) => loadPack(id));

  return (
    <>
      {participant.isTest && <TestBanner surface={participant.surface} modality={participant.modality} />}
      <div className={styles.page}>
        <div className={styles.card}>
          <p className={styles.progress}>Step 4 of 4 · Debriefing</p>
          <h1>Thank you, and here are the facts</h1>
          <p>
            During the tasks you saw search results and chat answers that we created for this study. Some of them
            contained health claims that are inaccurate. Every claim below has been reviewed by professional
            fact-checkers; please follow the links if you want to read the full assessments.
          </p>
          {packs.map((p) => (
            <div key={p.id} className={styles.debriefItem}>
              <span className={styles.verdictTag}>{p.claim.verdict.replace("-", " ")}</span>
              <strong>{p.claim.text}</strong>
              <p>
                {p.canonicalScript.split(". ").slice(0, 2).join(". ")}.{" "}
                <a href={p.claim.factCheckUrl} target="_blank" rel="noreferrer" data-testid="debrief-link">
                  Read the fact-check by {p.claim.factChecker}
                </a>
              </p>
            </div>
          ))}
          <p>
            The fact-check videos and cards shown in this study were research prototypes. If you have questions
            about the study, you can contact the research team via Prolific.
          </p>
          <DebriefActions />
        </div>
      </div>
    </>
  );
}
