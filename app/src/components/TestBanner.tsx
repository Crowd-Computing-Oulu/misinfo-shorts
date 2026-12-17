"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Modality, Surface } from "@/lib/conditions";
import TestFeedback from "./TestFeedback";
import styles from "./test-banner.module.css";

export type TestTopicLink = { id: string; href: string; current: boolean };

export type TestBannerProps = {
  surface: Surface;
  modality: Modality;
  /** Where "Skip" goes. Omit on the last screen of the flow. */
  skipUrl?: string;
  skipLabel?: string;
  /** One link per task in this run's order, so a researcher can jump straight to a topic. */
  topics?: TestTopicLink[];
};

// "alpha-demo" -> "alpha", so start every pack id with a word of its own
const shortTopic = (id: string) => id.split("-")[0];

export default function TestBanner({ surface, modality, skipUrl, skipLabel, topics }: TestBannerProps) {
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  const exit = async () => {
    setLeaving(true);
    try {
      await fetch("/api/test", { method: "DELETE" });
    } catch {
      // leaving anyway; a stale cookie is cleared on the next real session start
    }
    // full navigation so every server component re-renders without the cookie
    window.location.href = "/";
  };

  return (
    <div className={styles.banner} data-testid="test-banner">
      <span className={styles.tag}>TEST MODE</span>
      <span className={styles.condition}>
        {surface} × {modality}
      </span>
      <span className={styles.note}>answers are prefilled · nothing is recorded</span>
      {topics && (
        <nav className={styles.topics} aria-label="Jump to topic">
          {topics.map((t, i) => (
            <Link
              key={t.id}
              href={t.href}
              title={t.id}
              className={styles.topic}
              aria-current={t.current ? "page" : undefined}
              data-testid="test-topic"
            >
              {i + 1} {shortTopic(t.id)}
            </Link>
          ))}
        </nav>
      )}
      <span className={styles.spacer} />
      <button
        className={styles.action}
        onClick={() => setFeedbackOpen((open) => !open)}
        aria-expanded={feedbackOpen}
        data-testid="test-feedback-toggle"
      >
        Feedback
      </button>
      {skipUrl && (
        <button className={styles.action} onClick={() => router.push(skipUrl)} data-testid="test-skip">
          {skipLabel ?? "Skip"} →
        </button>
      )}
      <button className={styles.action} onClick={exit} disabled={leaving} data-testid="test-exit">
        Exit
      </button>
      {feedbackOpen && (
        <TestFeedback
          surface={surface}
          modality={modality}
          topic={topics?.find((t) => t.current)?.id}
          onClose={() => setFeedbackOpen(false)}
        />
      )}
    </div>
  );
}
