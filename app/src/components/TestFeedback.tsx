"use client";

import { useState } from "react";
import type { Modality, Surface } from "@/lib/conditions";
import styles from "./test-banner.module.css";

type Props = {
  surface: Surface;
  modality: Modality;
  /** The topic on task screens, so the note is filed under it. */
  topic?: string;
  onClose: () => void;
};

// A small panel pinned to the lower right for a tester to leave a note about
// the screen they are on. The condition is shown for orientation only; the
// server files the note under the cookie's condition.
export default function TestFeedback({ surface, modality, topic, onClose }: Props) {
  const [text, setText] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Mounted only after a click, so this never runs on the server.
  const [page] = useState(() => (typeof window === "undefined" ? "" : window.location.pathname + window.location.search));

  const send = async () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: trimmed, page, topic }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setText("");
      setStatus("Saved. Thanks.");
    } catch (e) {
      setStatus(`Could not save (${e instanceof Error ? e.message : "error"}). Try again.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.feedback} role="dialog" aria-label="Test feedback" data-testid="test-feedback">
      <div className={styles.feedbackHead}>
        <strong>Feedback</strong>
        <span className={styles.feedbackWhere}>
          {surface} × {modality}
          {topic ? ` · ${topic}` : ""}
          {page ? ` · ${page}` : ""}
        </span>
        <button type="button" className={styles.feedbackClose} onClick={onClose} aria-label="Close feedback">
          ×
        </button>
      </div>
      <textarea
        autoFocus
        className={styles.feedbackText}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
        }}
        placeholder="What did you notice on this screen? Anything goes: wording, layout, timing, bugs."
        rows={4}
        maxLength={5000}
        data-testid="test-feedback-text"
      />
      <div className={styles.feedbackFoot}>
        <span className={styles.feedbackStatus} data-testid="test-feedback-status" aria-live="polite">
          {status}
        </span>
        <button
          type="button"
          className={styles.action}
          onClick={send}
          disabled={busy || !text.trim()}
          data-testid="test-feedback-send"
        >
          Send
        </button>
      </div>
    </div>
  );
}
