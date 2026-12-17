"use client";

import { useEffect, useState } from "react";
import styles from "./flow.module.css";

const COMPLETION_URL =
  process.env.NEXT_PUBLIC_PROLIFIC_COMPLETION_URL ?? "https://app.prolific.com/submissions/complete?cc=DEMO1234";

export default function DebriefActions() {
  const [marked, setMarked] = useState(false);

  useEffect(() => {
    fetch("/api/participant", { method: "PATCH" })
      .then(() => setMarked(true))
      .catch(() => setMarked(true)); // never trap the participant on a network hiccup
  }, []);

  return (
    <a href={COMPLETION_URL} data-testid="prolific-return">
      <button className={styles.button} disabled={!marked}>
        Return to Prolific and claim payment
      </button>
    </a>
  );
}
