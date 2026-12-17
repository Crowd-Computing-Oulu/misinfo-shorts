"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { itemPayload, rankedItems } from "@/lib/feed";
import { log } from "@/lib/logger";
import ShortsUnit from "./ShortsUnit";
import FeedPost, { type FeedEmit, type LockedModalTarget } from "./FeedPost";
import type { SurfaceProps } from "./Serp";
import styles from "./feed.module.css";

const DWELL_BEFORE_CONTINUE_S = 15;

const LOCKED_COPY: Record<LockedModalTarget, string> = {
  author: "this account's profile",
  comments: "the comments on this post",
  share: "the share sheet",
  image: "this post",
};

// Instagram-style feed under a neutral brand. The order is pack.feed, the
// same for everyone. Nothing forces the unit into view; whether and how long
// each item was seen is logged (FeedPost). Continue sits at the very end,
// after a 15 s dwell, so reaching it means having scrolled past everything.
export default function Feed({ pack, modality, onComplete }: SurfaceProps) {
  const [secondsLeft, setSecondsLeft] = useState(DWELL_BEFORE_CONTINUE_S);
  const [locked, setLocked] = useState<LockedModalTarget | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    log("page_view", { surface: "feed", packId: pack.id });
    const t = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [pack.id]);

  useEffect(() => {
    const el = endRef.current;
    if (!el) return;
    const obs = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        log("feed_end_reached", { surface: "feed", packId: pack.id });
        obs.disconnect();
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [pack.id]);

  // extra goes first so it can never override the contract fields.
  const emit = useCallback<FeedEmit>(
    (type, item, rank, extra) => log(type, { ...extra, surface: "feed", packId: pack.id, ...itemPayload(item, rank) }),
    [pack.id]
  );

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <span className={styles.logo}>Glimpse</span>
        <span className={styles.topIcons} aria-hidden>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 21s-7-4.5-9.5-9C.5 8 3 4 7 4c2 0 3.5 1 5 2.5C13.5 5 15 4 17 4c4 0 6.5 4 4.5 8-2.5 4.5-9.5 9-9.5 9z" /></svg>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" /></svg>
        </span>
      </header>

      <main className={styles.column}>
        {rankedItems(pack).map(({ item, rank }) => (
          <FeedPost key={item.id} item={item} rank={rank} pack={pack} emit={emit} onLocked={setLocked}>
            {item.kind === "unit" && <ShortsUnit pack={pack} modality={modality} />}
          </FeedPost>
        ))}

        <div ref={endRef} className={styles.end} data-testid="feed-end">
          <p>You are all caught up.</p>
          <button
            className={styles.continueBtn}
            disabled={secondsLeft > 0}
            onClick={() => {
              log("task_complete", { surface: "feed", packId: pack.id });
              onComplete();
            }}
            data-testid="continue-btn"
          >
            {secondsLeft > 0 ? `Continue (${secondsLeft})` : "Continue"}
          </button>
        </div>
      </main>

      {locked && (
        <div className={styles.modalOverlay} onClick={() => setLocked(null)}>
          <div className={styles.modal} onClick={(e) => e.stopPropagation()} data-testid="feed-locked-modal" role="dialog">
            <strong>External content is disabled in this study.</strong>
            <p>In a real feed you would now open {LOCKED_COPY[locked]}. For this study, please keep scrolling the feed.</p>
            <button onClick={() => setLocked(null)}>Back to feed</button>
          </div>
        </div>
      )}
    </div>
  );
}
