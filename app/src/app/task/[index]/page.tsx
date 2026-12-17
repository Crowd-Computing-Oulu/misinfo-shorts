import { redirect } from "next/navigation";
import SurveyForm from "@/components/SurveyForm";
import TaskRunner from "@/components/TaskRunner";
import TestBanner from "@/components/TestBanner";
import { currentParticipant } from "@/lib/participant-server";
import { orderForParticipant, orderForTestRun, TASK_TOPICS } from "@/lib/flow";
import { loadPack, loadPackResolved } from "@/lib/pack";
import { beliefField, exposureFields } from "@/lib/study";

export const dynamic = "force-dynamic";

export default async function TaskPage({
  params,
  searchParams,
}: {
  params: Promise<{ index: string }>;
  searchParams: Promise<{ step?: string }>;
}) {
  const participant = await currentParticipant();
  if (!participant) redirect("/");

  const { index: indexRaw } = await params;
  const { step } = await searchParams;
  const index = Number(indexRaw);
  if (!Number.isInteger(index) || index < 0 || index >= TASK_TOPICS.length) redirect("/task/0");

  const order = participant.isTest
    ? orderForTestRun((t) => Boolean(loadPack(t).renditions.video.variants))
    : orderForParticipant(participant.id);
  // "auto" serves the best rendered variant each pack has (see VARIANT_ORDER in pack.ts)
  const pack = loadPackResolved(order[index], "auto");
  const isLast = index === TASK_TOPICS.length - 1;
  const afterRatingUrl = isLast ? "/survey/post" : `/task/${index + 1}`;
  const test = participant.isTest
    ? {
        surface: participant.surface,
        modality: participant.modality,
        topics: order.map((id, i) => ({ id, href: `/task/${i}`, current: i === index })),
      }
    : undefined;

  if (step === "rate") {
    return (
      <SurveyForm
        surveyName={`exposure_${pack.id}`}
        title="About what you just saw"
        fields={[beliefField(pack.id, pack.claim.text, "post"), ...exposureFields(pack.id)]}
        nextUrl={afterRatingUrl}
        progress={`Step 2 of 4 · Task ${index + 1} of ${TASK_TOPICS.length} · Quick ratings`}
        test={test}
      />
    );
  }

  return (
    <>
      {test && <TestBanner {...test} skipUrl={`/task/${index}?step=rate`} skipLabel={`Skip task ${index + 1}`} />}
      <TaskRunner
        pack={pack}
        surface={participant.surface}
        modality={participant.modality}
        nextUrl={`/task/${index}?step=rate`}
      />
    </>
  );
}
