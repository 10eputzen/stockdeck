import { useEffect, useRef, useState, type CSSProperties } from "react";

/** Ab dieser Zugweite (px, nach Dämpfung) lädt die Seite beim Loslassen neu. */
const PULL_THRESHOLD = 64;
const MAX_PULL = 96;
/** Der Finger bewegt den Kreis nur halb so weit: fühlt sich gebremst an wie bei nativen Apps. */
const DAMPING = 0.5;

/**
 * Herunterziehen am Seitenanfang lädt neu (Touch-Geräte). Der Kreis schwebt über dem Inhalt,
 * nichts verschiebt sich. Aus, solange ein Dialog oder ein Blatt offen ist.
 */
export function PullToRefresh({ onRefresh, enabled }: { onRefresh: () => void; enabled: boolean }) {
  const [pull, setPull] = useState(0);
  const refresh = useRef(onRefresh);
  useEffect(() => {
    refresh.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number } | null = null;
    let dist = 0;
    const reset = () => {
      start = null;
      dist = 0;
      setPull(0);
    };
    const onStart = (e: TouchEvent) => {
      const blocked = e.touches.length !== 1 || window.scrollY > 0 || document.querySelector("dialog[open], .sheet");
      start = blocked ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY };
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      // Seitlich gewischt oder nach oben gescrollt: kein Neuladen
      if (dist === 0 && (dy <= 0 || Math.abs(dx) > dy)) {
        reset();
        return;
      }
      dist = pullDistance(dy);
      setPull(dist);
      // Am Seitenanfang nicht zusätzlich den Browser nachfedern oder selbst neu laden lassen
      if (e.cancelable) e.preventDefault();
    };
    const onEnd = () => {
      if (start && dist >= PULL_THRESHOLD) refresh.current();
      reset();
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", reset);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", reset);
    };
  }, [enabled]);

  if (pull === 0) return null;
  const progress = Math.min(1, pull / PULL_THRESHOLD);
  return (
    <div
      className={`ptr ${progress >= 1 ? "ready" : ""}`}
      style={{ "--pull": `${pull}px`, "--progress": progress } as CSSProperties}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" width="20" height="20">
        <path d="M12 5v14M6 13l6 6 6-6" />
      </svg>
    </div>
  );
}

/** Gedämpfte Zugweite für eine Fingerbewegung von `dy` px nach unten. */
const pullDistance = (dy: number) => Math.max(0, Math.min(MAX_PULL, dy * DAMPING));
