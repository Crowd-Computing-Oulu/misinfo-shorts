// Study content that the sync step copies from the active content set into
// app/.study/. Server side only. Edit content/demo/ or private/, never the copy.
import { readFileSync } from "node:fs";
import path from "node:path";
import type { FieldDef } from "./measures";

export type Survey = {
  /** Belief item, with {claim} where the claim goes. */
  belief: string;
  pre: FieldDef[];
  exposure: FieldDef[];
  post: FieldDef[];
};

const read = <T>(name: string): T =>
  JSON.parse(readFileSync(path.join(process.cwd(), ".study", name), "utf8")) as T;

export const loadTopics = () => read<string[]>("topics.json");
export const loadSurvey = () => read<Survey>("survey.json");

export const beliefField = (packId: string, claimText: string, phase: "pre" | "post"): FieldDef => ({
  id: `belief_${phase}_${packId}`,
  label: loadSurvey().belief.replace("{claim}", () => claimText),
  type: "likert7",
  required: true,
});

export const exposureFields = (packId: string): FieldDef[] =>
  loadSurvey().exposure.map((f) => ({ ...f, id: `${f.id}_${packId}` }));
