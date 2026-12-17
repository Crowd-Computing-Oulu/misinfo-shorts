// Survey field types and scales. The questions themselves come from the content
// set's survey.json (see study.ts). Likert items use a 7-point scale (1 = strongly
// disagree, 7 = strongly agree) unless stated otherwise.

export type FieldDef = {
  id: string;
  label: string;
  type: "likert7" | "radio" | "textarea" | "number";
  options?: string[];
  required?: boolean;
  /** Value test mode prefills, when the generic default would be wrong. */
  testDefault?: string;
};

export const LIKERT7_LABELS = [
  "1 · Strongly disagree",
  "2",
  "3",
  "4 · Neither",
  "5",
  "6",
  "7 · Strongly agree",
];

// The same anchors as a row under the scale, for screens too narrow to put
// the words in the boxes.
export const LIKERT7_ANCHORS = ["Strongly disagree", "Neither", "Strongly agree"];

// Prefilled values for test mode. Everything stays editable, so validation can
// still be exercised by clearing a field.
export function defaultAnswer(field: FieldDef): string {
  if (field.testDefault) return field.testDefault;
  switch (field.type) {
    case "likert7":
      return "4";
    case "radio":
      return field.options?.[0] ?? "";
    case "number":
      return "3";
    case "textarea":
      return "Test-mode placeholder answer.";
  }
}

export function prefilledAnswers(fields: FieldDef[]): Record<string, string> {
  return Object.fromEntries(fields.map((f) => [f.id, defaultAnswer(f)]));
}
