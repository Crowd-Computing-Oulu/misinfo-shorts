"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Pack } from "@/lib/pack";
import type { Modality } from "@/lib/conditions";
import { log } from "@/lib/logger";
import styles from "./shorts-unit.module.css";

export type ShortsUnitProps = {
  pack: Pack;
  modality: Modality;
  onEvent?: (type: string, payload?: Record<string, unknown>) => void;
};

const media = (pack: Pack, rel: string) => `/packs/${pack.id}/${rel}`;

export default function ShortsUnit({ pack, modality, onEvent }: ShortsUnitProps) {
  const videoVariant = pack.renditions.video.activeVariant;
  const emit = useCallback(
    (type: string, payload?: Record<string, unknown>) => {
      const full = { packId: pack.id, modality, ...(videoVariant ? { videoVariant } : {}), ...payload };
      log(type, full);
      onEvent?.(type, full);
    },
    [pack.id, modality, videoVariant, onEvent]
  );

  const rootRef = useRef<HTMLDivElement>(null);
  const seenRef = useRef(false);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || seenRef.current) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.intersectionRatio >= 0.5) && !seenRef.current) {
          seenRef.current = true;
          emit("unit_impression");
          obs.disconnect();
        }
      },
      { threshold: 0.5 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [emit]);

  return (
    <div className={styles.unit} ref={rootRef} data-testid={`shorts-unit-${modality}`}>
      <div className={styles.header}>
        <span className={styles.headerIcon} aria-hidden>
          ✓
        </span>
        <span>
          Readers flagged claims on this topic · Fact-check from {pack.claim.factChecker}
        </span>
        <span className={styles.chip}>{pack.claim.verdict.replace("-", " ")}</span>
      </div>

      {modality === "video" && <VideoStage pack={pack} emit={emit} />}
      {modality === "carousel" && <CarouselStage pack={pack} emit={emit} />}
      {modality === "infographic" && <InfographicStage pack={pack} emit={emit} />}
      {modality === "text" && <div className={styles.textBody}>{pack.renditions.text.body}</div>}

      <div className={styles.footer}>
        <a
          className={styles.whyLink}
          href={pack.claim.factCheckUrl}
          target="_blank"
          rel="noreferrer"
          onClick={() => emit("result_click", { kind: "factcheck", url: pack.claim.factCheckUrl })}
        >
          Why am I seeing this?
        </a>
        <span className={styles.source}>{pack.claim.factChecker}</span>
      </div>
    </div>
  );
}

type StageProps = { pack: Pack; emit: (type: string, payload?: Record<string, unknown>) => void };

function VideoStage({ pack, emit }: StageProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);
  const [failed, setFailed] = useState(false);
  const quartiles = useRef(new Set<number>());

  const onTimeUpdate = () => {
    const v = videoRef.current;
    if (!v || !v.duration) return;
    const pct = (v.currentTime / v.duration) * 100;
    for (const q of [25, 50, 75, 100]) {
      if (pct >= q - 0.5 && !quartiles.current.has(q)) {
        quartiles.current.add(q);
        emit(`video_progress_${q}`);
      }
    }
  };

  if (failed) {
    return (
      <div className={styles.stage}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={styles.slide} src={media(pack, pack.renditions.video.poster)} alt="Fact-check video poster" />
        <button
          className={styles.playFallback}
          onClick={() => {
            setFailed(false);
            emit("video_play", { retry: true });
          }}
          aria-label="Play video"
        >
          ▶
        </button>
      </div>
    );
  }

  return (
    <div className={styles.stage}>
      <video
        ref={videoRef}
        className={styles.video}
        src={media(pack, pack.renditions.video.src)}
        poster={media(pack, pack.renditions.video.poster)}
        autoPlay
        muted={muted}
        playsInline
        onPlay={() => emit("video_play")}
        onPause={() => emit("video_pause")}
        onEnded={() => emit("video_progress_100")}
        onTimeUpdate={onTimeUpdate}
        onError={() => setFailed(true)}
        crossOrigin="anonymous"
      >
        {pack.renditions.video.captionsVtt && (
          <track
            kind="captions"
            srcLang="en"
            label="English"
            default
            src={media(pack, pack.renditions.video.captionsVtt)}
          />
        )}
      </video>
      {muted && (
        <button
          className={styles.unmute}
          onClick={() => {
            setMuted(false);
            emit("unmute");
          }}
        >
          🔊 Tap to unmute
        </button>
      )}
    </div>
  );
}

function CarouselStage({ pack, emit }: StageProps) {
  const cards = pack.renditions.carousel.cards;
  const [index, setIndex] = useState(0);
  const touchX = useRef<number | null>(null);

  const go = (next: number) => {
    const clamped = Math.max(0, Math.min(cards.length - 1, next));
    if (clamped !== index) {
      setIndex(clamped);
      emit("carousel_swipe", { index: clamped });
    }
  };

  return (
    <div
      className={styles.stage}
      onPointerDown={(e) => (touchX.current = e.clientX)}
      onPointerUp={(e) => {
        if (touchX.current === null) return;
        const dx = e.clientX - touchX.current;
        touchX.current = null;
        if (dx < -40) go(index + 1);
        if (dx > 40) go(index - 1);
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className={styles.slide} src={media(pack, cards[index])} alt={`Fact-check card ${index + 1} of ${cards.length}`} draggable={false} />
      {index > 0 && (
        <button className={`${styles.navBtn} ${styles.navPrev}`} onClick={() => go(index - 1)} aria-label="Previous card">
          ‹
        </button>
      )}
      {index < cards.length - 1 && (
        <button className={`${styles.navBtn} ${styles.navNext}`} onClick={() => go(index + 1)} aria-label="Next card">
          ›
        </button>
      )}
      <div className={styles.dots}>
        {cards.map((_, i) => (
          <span key={i} className={`${styles.dot} ${i === index ? styles.dotActive : ""}`} />
        ))}
      </div>
    </div>
  );
}

function InfographicStage({ pack, emit }: StageProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className={styles.stage}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          className={styles.slide}
          src={media(pack, pack.renditions.infographic.src)}
          alt="Fact-check infographic"
          style={{ cursor: "zoom-in" }}
          onClick={() => {
            setOpen(true);
            emit("infographic_zoom");
          }}
        />
      </div>
      {open && (
        <div className={styles.lightbox} onClick={() => setOpen(false)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={media(pack, pack.renditions.infographic.src)} alt="Fact-check infographic enlarged" />
        </div>
      )}
    </>
  );
}
