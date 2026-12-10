import { useCallback, useEffect, useRef, useState } from "react";

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Runs a fake long job in steps, so the demo shows the same progress the desktop
 * app shows while it reads audio or copies files.
 */
export function useProgress() {
  const [progress, setProgress] = useState<number | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearInterval(timer.current), []);

  const run = useCallback((steps: number, onDone: () => void) => {
    window.clearInterval(timer.current);
    const interval = reducedMotion() ? 0 : Math.max(40, Math.min(120, 2400 / Math.max(steps, 1)));
    if (interval === 0) {
      setProgress(null);
      onDone();
      return;
    }
    let done = 0;
    setProgress(0);
    timer.current = window.setInterval(() => {
      done += 1;
      setProgress(done / steps);
      if (done >= steps) {
        window.clearInterval(timer.current);
        setProgress(null);
        onDone();
      }
    }, interval);
  }, []);

  return { progress, running: progress !== null, run };
}
