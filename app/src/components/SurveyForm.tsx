"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LIKERT7_ANCHORS, LIKERT7_LABELS, prefilledAnswers, type FieldDef } from "@/lib/measures";
import TestBanner, { type TestBannerProps } from "./TestBanner";
import styles from "./flow.module.css";

export type SurveyFormProps = {
  surveyName: string;
  title: string;
  intro?: string;
  fields: FieldDef[];
  submitLabel?: string;
  nextUrl: string;
  progress?: string;
  /** Test mode: prefill every field and show the banner above the form. */
  test?: Omit<TestBannerProps, "skipUrl">;
};

export default function SurveyForm({
  surveyName,
  title,
  intro,
  fields,
  submitLabel,
  nextUrl,
  progress,
  test,
}: SurveyFormProps) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Record<string, string>>(() => (test ? prefilledAnswers(fields) : {}));
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const set = (id: string, value: string) => setAnswers((a) => ({ ...a, [id]: value }));

  const submit = async () => {
    const missing = fields.filter((f) => f.required && !answers[f.id]);
    if (missing.length) {
      setError("Please answer all required questions before continuing.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/survey", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: surveyName, answers }),
      });
      if (!res.ok) throw new Error(String(res.status));
      router.push(nextUrl);
    } catch {
      setSubmitting(false);
      setError("Saving failed. Please try again.");
    }
  };

  return (
    <>
      {test && <TestBanner {...test} skipUrl={nextUrl} />}
      <div className={styles.page}>
        <div className={styles.card}>
          {progress && <p className={styles.progress}>{progress}</p>}
          <h1>{title}</h1>
          {intro && <p>{intro}</p>}
          {fields.map((f) => (
            <div key={f.id} className={styles.field}>
              <span className={styles.fieldLabel}>{f.label}</span>
              {f.type === "likert7" && (
                <>
                  <div className={styles.likertRow} role="radiogroup" aria-label={f.label}>
                    {LIKERT7_LABELS.map((label, i) => {
                      // "1 · Strongly disagree" splits into the number and the anchor text
                      const [num, text] = label.split(" · ");
                      return (
                        <label key={i}>
                          <input
                            type="radio"
                            name={f.id}
                            value={String(i + 1)}
                            checked={answers[f.id] === String(i + 1)}
                            onChange={() => set(f.id, String(i + 1))}
                          />
                          {num}
                          {text && <span className={styles.likertText}> · {text}</span>}
                        </label>
                      );
                    })}
                  </div>
                  <div className={styles.likertAnchors} aria-hidden data-testid="likert-anchors">
                    {LIKERT7_ANCHORS.map((a) => (
                      <span key={a}>{a}</span>
                    ))}
                  </div>
                </>
              )}
              {f.type === "radio" && (
                <div className={styles.radioCol}>
                  {(f.options ?? []).map((opt) => (
                    <label key={opt}>
                      <input
                        type="radio"
                        name={f.id}
                        value={opt}
                        checked={answers[f.id] === opt}
                        onChange={() => set(f.id, opt)}
                      />
                      {opt}
                    </label>
                  ))}
                </div>
              )}
              {f.type === "textarea" && (
                <textarea
                  className={styles.textarea}
                  value={answers[f.id] ?? ""}
                  onChange={(e) => set(f.id, e.target.value)}
                />
              )}
              {f.type === "number" && (
                <input type="number" value={answers[f.id] ?? ""} onChange={(e) => set(f.id, e.target.value)} />
              )}
            </div>
          ))}
          {error && <p className={styles.error}>{error}</p>}
          <button className={styles.button} onClick={submit} disabled={submitting} data-testid="survey-submit">
            {submitLabel ?? "Continue"}
          </button>
        </div>
      </div>
    </>
  );
}
