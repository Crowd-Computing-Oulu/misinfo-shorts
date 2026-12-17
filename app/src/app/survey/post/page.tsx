import { redirect } from "next/navigation";
import SurveyForm from "@/components/SurveyForm";
import { currentParticipant } from "@/lib/participant-server";
import { loadSurvey } from "@/lib/study";

export const dynamic = "force-dynamic";

export default async function PostSurveyPage() {
  const participant = await currentParticipant();
  if (!participant) redirect("/");

  return (
    <SurveyForm
      surveyName="post"
      title="Final questions"
      intro="You have finished all the search tasks. A few final questions about your experience."
      fields={loadSurvey().post}
      nextUrl="/debrief"
      submitLabel="Finish"
      progress="Step 3 of 4 · Final questions"
      test={participant.isTest ? { surface: participant.surface, modality: participant.modality } : undefined}
    />
  );
}
