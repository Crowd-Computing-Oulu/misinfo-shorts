import { redirect } from "next/navigation";
import SurveyForm from "@/components/SurveyForm";
import { currentParticipant } from "@/lib/participant-server";
import { loadPack } from "@/lib/pack";
import { TASK_TOPICS } from "@/lib/flow";
import { beliefField, loadSurvey } from "@/lib/study";

export const dynamic = "force-dynamic";

export default async function PreSurveyPage() {
  const participant = await currentParticipant();
  if (!participant) redirect("/");

  const beliefFields = TASK_TOPICS.map((id) => {
    const pack = loadPack(id);
    return beliefField(id, pack.claim.text, "pre");
  });

  return (
    <SurveyForm
      surveyName="pre"
      title="Before we start"
      intro="First, a few background questions and your view on some statements people encounter online. There are no right or wrong answers; please answer honestly."
      fields={[...loadSurvey().pre, ...beliefFields]}
      nextUrl="/task/0"
      progress="Step 1 of 4 · Background questionnaire"
      test={participant.isTest ? { surface: participant.surface, modality: participant.modality } : undefined}
    />
  );
}
