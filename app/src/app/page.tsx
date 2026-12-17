"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { Condition } from "@/lib/conditions";
import TestBanner from "@/components/TestBanner";
import styles from "@/components/flow.module.css";

function EntryInner() {
  const router = useRouter();
  const params = useSearchParams();
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [testCondition, setTestCondition] = useState<Condition | null>(null);

  const pid = params.get("PROLIFIC_PID") ?? params.get("pid") ?? "";
  const forceRaw = params.get("forceCondition"); // e.g. "serp:video" (dev/test only)
  const wantsTest = params.get("test") === "true";
  const testKey = params.get("key") ?? "";
  const testConditionParam = params.get("condition");

  // Test mode needs the admin key. Without a valid one this quietly does
  // nothing and the page behaves like an ordinary study entry.
  useEffect(() => {
    if (!wantsTest) return;
    let cancelled = false;
    fetch("/api/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: testKey, condition: testConditionParam }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Condition | null) => {
        if (cancelled || !data) return;
        setTestCondition({ surface: data.surface, modality: data.modality });
        setChecked(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [wantsTest, testKey, testConditionParam]);

  const begin = async () => {
    if (testCondition) {
      router.push("/survey/pre");
      return;
    }
    setSubmitting(true);
    setError(null);
    const force = forceRaw?.includes(":")
      ? { surface: forceRaw.split(":")[0], modality: forceRaw.split(":")[1] }
      : undefined;
    try {
      const res = await fetch("/api/participant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pid: pid || `ANON-${Math.random().toString(36).slice(2, 10)}`,
          studyId: params.get("STUDY_ID") ?? undefined,
          sessionId: params.get("SESSION_ID") ?? undefined,
          force,
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      router.push("/survey/pre");
    } catch {
      setSubmitting(false);
      setError("Something went wrong starting the session. Please try again.");
    }
  };

  return (
    <>
      {testCondition && <TestBanner {...testCondition} skipUrl="/survey/pre" />}
      <div className={styles.page}>
        <div className={styles.card}>
          <h1>Evaluating Online Information</h1>
          <p>
            Thank you for taking part in this research study. You will complete a short questionnaire, carry out
            five brief information-search tasks, and answer some follow-up questions. The session takes about 15
            minutes.
          </p>
          <div className={styles.consentBox} data-testid="consent-text">
            <p>
              <strong>Consent to participate.</strong> Your participation is voluntary and you may withdraw at any
              time by closing this tab. We record your questionnaire answers and your interactions with the study
              pages (clicks, viewing time). We do not collect your name or contact details; your Prolific ID is
              stored only to manage payment and is removed from the published dataset. Data is stored securely on
              university infrastructure and used for scientific research only.
            </p>
            <p>
              Some material shown during the tasks contains health claims that are inaccurate. A full explanation
              with reliable sources is provided at the end of the session.
            </p>
          </div>
          <label className={styles.checkboxRow}>
            <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} data-testid="consent-check" />
            <span>I have read the information above, I am 18 or older, and I consent to participate.</span>
          </label>
          {error && <p className={styles.error}>{error}</p>}
          <button className={styles.button} disabled={!checked || submitting} onClick={begin} data-testid="consent-btn">
            I consent, begin
          </button>
        </div>
      </div>
    </>
  );
}

export default function EntryPage() {
  return (
    <Suspense>
      <EntryInner />
    </Suspense>
  );
}
