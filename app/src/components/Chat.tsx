"use client";

import { useEffect, useRef, useState } from "react";
import type { Pack } from "@/lib/pack";
import { log } from "@/lib/logger";
import ShortsUnit from "./ShortsUnit";
import type { SurfaceProps } from "./Serp";
import styles from "./chat.module.css";

const CHARS_PER_SECOND = 40;

// index just after the second sentence, where the unit renders inline
function splitPoint(text: string) {
  const matches = [...text.matchAll(/[.!?]\s/g)];
  return matches.length >= 2 ? matches[1].index! + 1 : Math.floor(text.length / 3);
}

export default function Chat({ pack, modality, onComplete }: SurfaceProps) {
  const [question, setQuestion] = useState(pack.query);
  const [sent, setSent] = useState(false);
  const [streamed, setStreamed] = useState(0);
  const [done, setDone] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const answer = pack.chatAnswer;
  const split = splitPoint(answer);

  useEffect(() => {
    log("page_view", { surface: "chat", packId: pack.id });
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [pack.id]);

  const send = () => {
    if (sent) return;
    setSent(true);
    log("query_submit", { surface: "chat", packId: pack.id, query: question });
    timerRef.current = setInterval(() => {
      setStreamed((n) => {
        const next = Math.min(answer.length, n + 2);
        if (next >= answer.length && timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
          setDone(true);
          log("chat_stream_done", { surface: "chat", packId: pack.id });
        }
        return next;
      });
    }, 2000 / CHARS_PER_SECOND);
  };

  const beforeUnit = answer.slice(0, Math.min(streamed, split));
  const afterUnit = streamed > split ? answer.slice(split, streamed) : "";
  const showUnit = streamed >= split;

  return (
    <div className={styles.page}>
      <aside className={styles.sidebar}>
        <div className={styles.brand}>
          <em>Clarity&nbsp;AI</em>
        </div>
        <div className={styles.historyItem}>New conversation</div>
        <div className={styles.historyItem}>Trip planning help</div>
        <div className={styles.historyItem}>Email draft review</div>
      </aside>

      <main className={styles.main}>
        <div className={styles.thread}>
          {sent && <div className={styles.userMsg}>{question}</div>}
          {sent && (
            <div className={styles.assistantMsg}>
              <span className={styles.avatar} aria-hidden>
                C
              </span>
              <div className={styles.assistantBody} data-testid="assistant-message">
                <p>
                  {beforeUnit}
                  {!showUnit && !done && <span className={styles.cursor} />}
                </p>
                {showUnit && (
                  <div className={styles.unitWrap}>
                    <p className={styles.unitIntro}>Here is a short fact-check on this claim:</p>
                    <ShortsUnit pack={pack} modality={modality} />
                  </div>
                )}
                {afterUnit && (
                  <p>
                    {afterUnit}
                    {!done && <span className={styles.cursor} />}
                  </p>
                )}
                {done && (
                  <button
                    className={styles.continueBtn}
                    data-testid="continue-btn"
                    onClick={() => {
                      log("task_complete", { surface: "chat", packId: pack.id });
                      onComplete();
                    }}
                  >
                    Continue
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className={styles.inputBar}>
          <div style={{ width: "100%", maxWidth: 720 }}>
            <div className={styles.inputBox}>
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                disabled={sent}
                aria-label="Message Clarity AI"
              />
              <button className={styles.sendBtn} onClick={send} disabled={sent} aria-label="Send" data-testid="send-btn">
                ↑
              </button>
            </div>
            <p className={styles.disclaimer}>Clarity AI can make mistakes. This is a research simulation.</p>
          </div>
        </div>
      </main>
    </div>
  );
}
