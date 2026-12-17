"use client";

import { useEffect, useRef, useState } from "react";
import type { Pack } from "@/lib/pack";
import type { Modality } from "@/lib/conditions";
import { log } from "@/lib/logger";
import ShortsUnit from "./ShortsUnit";
import styles from "./serp.module.css";

const DWELL_BEFORE_CONTINUE_S = 15;

export type SurfaceProps = {
  pack: Pack;
  modality: Modality;
  onComplete: () => void;
};

function domainOf(url: string) {
  try {
    const u = new URL(url);
    return { domain: u.hostname.replace(/^www\./, ""), path: u.pathname };
  } catch {
    return { domain: url, path: "" };
  }
}

type SerpResultProps = {
  r: Pack["serp"][number];
  rank: number;
  packId: string;
  onOpen: (url: string) => void;
};

// One organic result. Logs result_impression once, the first time at least
// half of it is visible, and result_click with the same id and rank.
function SerpResult({ r, rank, packId, onOpen }: SerpResultProps) {
  const ref = useRef<HTMLElement>(null);
  const { domain, path } = domainOf(r.url);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.intersectionRatio >= 0.5)) {
          log("result_impression", { surface: "serp", packId, id: r.id, rank, stance: r.stance });
          obs.disconnect();
        }
      },
      { threshold: 0.5 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [packId, r.id, r.stance, rank]);

  return (
    <article ref={ref} className={styles.result} data-testid="serp-result" data-item-id={r.id} data-rank={rank}>
      <div className={styles.resultUrl}>
        <span className={styles.favicon}>{domain[0]?.toUpperCase()}</span>
        <span>
          <span className={styles.resultDomain}>{domain}</span>
          <span className={styles.resultPath}>{path}</span>
        </span>
      </div>
      <a
        className={styles.resultTitle}
        href={r.url}
        onClick={(e) => {
          e.preventDefault();
          log("result_click", { surface: "serp", packId, id: r.id, rank, url: r.url, stance: r.stance });
          onOpen(r.url);
        }}
      >
        {r.title}
      </a>
      <p className={styles.snippet}>{r.snippet}</p>
    </article>
  );
}

export default function Serp({ pack, modality, onComplete }: SurfaceProps) {
  const [query, setQuery] = useState(pack.query);
  const [modalUrl, setModalUrl] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(DWELL_BEFORE_CONTINUE_S);

  useEffect(() => {
    log("page_view", { surface: "serp", packId: pack.id });
    const t = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [pack.id]);

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <div className={styles.logo} aria-label="Serchly">
          {"Serchly".split("").map((c, i) => (
            <span key={i}>{c}</span>
          ))}
        </div>
        <form
          className={styles.searchForm}
          onSubmit={(e) => {
            e.preventDefault();
            log("query_submit", { surface: "serp", packId: pack.id, query });
          }}
        >
          <div className={styles.searchBox}>
            <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search" />
            <span className={styles.searchIcon}>🔍</span>
          </div>
        </form>
      </header>

      <main className={styles.body}>
        <p className={styles.stats}>About 1,240,000 results (0.42 seconds)</p>

        <section className={styles.shelf} aria-label="Short videos">
          <h2 className={styles.shelfTitle}>Short videos</h2>
          <ShortsUnit pack={pack} modality={modality} />
        </section>

        {pack.serp.map((r, i) => (
          <SerpResult key={r.id} r={r} rank={i + 1} packId={pack.id} onOpen={setModalUrl} />
        ))}
      </main>

      <div className={styles.continueBar}>
        <button
          className={styles.continueBtn}
          disabled={secondsLeft > 0}
          onClick={() => {
            log("task_complete", { surface: "serp", packId: pack.id });
            onComplete();
          }}
          data-testid="continue-btn"
        >
          {secondsLeft > 0 ? `Continue (${secondsLeft})` : "Continue"}
        </button>
      </div>

      {modalUrl && (
        <div className={styles.modalOverlay} onClick={() => setModalUrl(null)}>
          <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
            <strong>External sites are disabled in this study.</strong>
            <p>
              In a real search you would now visit <em>{domainOf(modalUrl).domain}</em>. For this study, please
              continue exploring the results page.
            </p>
            <button onClick={() => setModalUrl(null)}>Back to results</button>
          </div>
        </div>
      )}
    </div>
  );
}
