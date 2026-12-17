"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { FeedItem, Pack } from "@/lib/pack";
import { avatarColor, formatCount, initials } from "@/lib/feed";
import styles from "./feed.module.css";

export type LockedTarget = "author" | "comments" | "share" | "more" | "image";
// The targets that open the locked modal. "more" is still a post_tap target
// and expands the caption in place.
export type LockedModalTarget = Exclude<LockedTarget, "more">;
export type FeedEmit = (type: string, item: FeedItem, rank: number, extra?: Record<string, unknown>) => void;

const VISIBLE_RATIO = 0.5;
const CAPTION_FOLD = 120;

// Line icons, inline so the feed makes no network requests for chrome.
const Icon = ({ d, filled }: { d: string; filled?: boolean }) => (
  <svg viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);
const HEART = "M12 21s-7-4.5-9.5-9C.5 8 3 4 7 4c2 0 3.5 1 5 2.5C13.5 5 15 4 17 4c4 0 6.5 4 4.5 8-2.5 4.5-9.5 9-9.5 9z";
const BUBBLE = "M21 12a9 9 0 0 1-13.5 7.8L3 21l1.2-4.5A9 9 0 1 1 21 12z";
const PLANE = "M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z";
const BOOKMARK = "M6 3h12v18l-6-4-6 4V3z";

// One post shell with a header, a body (a photo, or the ShortsUnit passed as
// children for the unit item), an action row, counts and a caption. It owns
// its own impression and dwell logging. It emits post_impression the first
// time it is at least half visible, post_dwell (ms) every time it drops below
// half, and once more on unmount if it was still visible then. A span also
// closes when the tab is hidden (screen off, app switch) and reopens when the
// tab returns with the post still at least half visible, so hidden time is
// never counted as dwell.
export default function FeedPost({
  item,
  rank,
  pack,
  emit,
  onLocked,
  children,
}: {
  item: FeedItem;
  rank: number;
  pack: Pack;
  emit: FeedEmit;
  onLocked: (target: LockedModalTarget) => void;
  children?: ReactNode;
}) {
  const rootRef = useRef<HTMLElement>(null);
  const [liked, setLiked] = useState(false);
  const [saved, setSaved] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const emitItem = useCallback(
    (type: string, extra?: Record<string, unknown>) => emit(type, item, rank, extra),
    [emit, item, rank]
  );

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    let enteredAt: number | null = null;
    let seen = false;
    // The observer's latest verdict, kept so a returning tab knows whether to
    // reopen the span without waiting for a new intersection record.
    let lastVisible = false;
    const openSpan = () => {
      enteredAt = performance.now();
      if (!seen) {
        seen = true;
        emitItem("post_impression");
      }
    };
    const closeSpan = () => {
      if (enteredAt === null) return;
      emitItem("post_dwell", { ms: Math.round(performance.now() - enteredAt) });
      enteredAt = null;
    };
    // One callback can carry several records for this post (a fast fling, a
    // layout shift when a caption expands, a programmatic scroll), so every
    // record is applied in delivery order. A span only opens while the tab is
    // visible; the visibility handler opens it when the tab comes back.
    const obs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          lastVisible = entry.intersectionRatio >= VISIBLE_RATIO;
          if (lastVisible && enteredAt === null && document.visibilityState !== "hidden") openSpan();
          else if (!lastVisible) closeSpan();
        }
      },
      { threshold: VISIBLE_RATIO }
    );
    const onVisibility = () => {
      if (document.visibilityState === "hidden") closeSpan();
      else if (lastVisible && enteredAt === null) openSpan();
    };
    document.addEventListener("visibilitychange", onVisibility);
    obs.observe(el);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      obs.disconnect();
      closeSpan();
    };
  }, [emitItem]);

  const tap = (target: LockedModalTarget) => {
    emitItem("post_tap", { target });
    onLocked(target);
  };

  const isUnit = item.kind === "unit";
  const handle = isUnit ? pack.claim.factChecker.toLowerCase().replace(/[^a-z0-9]+/g, ".") : item.author;
  const name = isUnit ? pack.claim.factChecker : item.name;
  const age = isUnit ? "Fact check" : item.age;
  const longCaption = !isUnit && item.caption.length > CAPTION_FOLD;
  const caption = isUnit ? "" : expanded || !longCaption ? item.caption : item.caption.slice(0, CAPTION_FOLD).trimEnd() + "…";

  return (
    <article ref={rootRef} className={styles.post} data-testid="feed-post" data-item-id={item.id} data-rank={rank}>
      <header className={styles.header}>
        <button type="button" className={styles.account} onClick={() => tap("author")}>
          <span className={styles.avatar} style={{ background: avatarColor(handle) }} aria-hidden>
            {initials(name)}
          </span>
          <span className={styles.name}>{name}</span>
          <span className={styles.age}>· {age}</span>
        </button>
      </header>

      {isUnit ? (
        <div className={styles.unitBody}>{children}</div>
      ) : (
        <button type="button" className={styles.imageBtn} onClick={() => tap("image")} aria-label={`Photo by ${name}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className={styles.image}
            src={`/packs/${pack.id}/${item.image}`}
            width={item.width}
            height={item.height}
            style={{ aspectRatio: `${item.width} / ${item.height}` }}
            alt=""
            loading="lazy"
          />
        </button>
      )}

      <div className={styles.actions}>
        <button
          type="button"
          className={`${styles.actionBtn} ${liked ? styles.liked : ""}`}
          aria-label={liked ? "Unlike" : "Like"}
          aria-pressed={liked}
          onClick={() => {
            const on = !liked;
            setLiked(on);
            emitItem("post_like", { on });
          }}
        >
          <Icon d={HEART} filled={liked} />
        </button>
        <button type="button" className={styles.actionBtn} aria-label="Comment" onClick={() => tap("comments")}>
          <Icon d={BUBBLE} />
        </button>
        <button type="button" className={styles.actionBtn} aria-label="Share" onClick={() => tap("share")}>
          <Icon d={PLANE} />
        </button>
        <span className={styles.spacer} />
        <button
          type="button"
          className={styles.actionBtn}
          aria-label={saved ? "Unsave" : "Save"}
          aria-pressed={saved}
          onClick={() => {
            const on = !saved;
            setSaved(on);
            emitItem("post_save", { on });
          }}
        >
          <Icon d={BOOKMARK} filled={saved} />
        </button>
      </div>

      {!isUnit && (
        <>
          <p className={styles.likes}>{formatCount(item.likes + (liked ? 1 : 0))} likes</p>
          <p className={styles.caption}>
            <span className={styles.captionAuthor}>{item.author}</span> {caption}
            {longCaption && !expanded && (
              <button type="button" className={styles.more} onClick={() => { setExpanded(true); emitItem("post_tap", { target: "more" }); }}>
                more
              </button>
            )}
          </p>
          <button type="button" className={styles.commentsLink} onClick={() => tap("comments")}>
            View all {formatCount(item.comments)} comments
          </button>
        </>
      )}
    </article>
  );
}
