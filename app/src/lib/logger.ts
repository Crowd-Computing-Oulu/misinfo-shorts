"use client";

// Client-side event logger. Batches events and flushes every 3 s; uses
// sendBeacon on page hide so tab closes don't lose the tail of the log.

type QueuedEvent = { ts: number; type: string; payload?: Record<string, unknown> };

const FLUSH_INTERVAL_MS = 3000;
let queue: QueuedEvent[] = [];
let timer: ReturnType<typeof setInterval> | null = null;
let listenersBound = false;

function flush(useBeacon = false) {
  if (queue.length === 0) return;
  const body = JSON.stringify({ events: queue });
  queue = [];
  if (useBeacon && typeof navigator !== "undefined" && navigator.sendBeacon) {
    navigator.sendBeacon("/api/events", new Blob([body], { type: "application/json" }));
    return;
  }
  fetch("/api/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => {
    // re-queue on network failure so the next flush retries
    queue.unshift(...(JSON.parse(body).events as QueuedEvent[]));
  });
}

function ensureStarted() {
  if (timer === null) timer = setInterval(() => flush(), FLUSH_INTERVAL_MS);
  if (!listenersBound && typeof document !== "undefined") {
    listenersBound = true;
    // On window, where the event arrives after every document listener, so a
    // dwell span that FeedPost closes on hide is already in this beacon.
    window.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flush(true);
    });
    window.addEventListener("pagehide", () => flush(true));
  }
}

export function log(type: string, payload?: Record<string, unknown>) {
  queue.push({ ts: Date.now(), type, ...(payload ? { payload } : {}) });
  ensureStarted();
}

export function flushNow() {
  flush();
}
