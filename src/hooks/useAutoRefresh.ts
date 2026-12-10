"use client";
import { useEffect, useRef } from "react";

export const AUTO_REFRESH_MS = 15_000;

// Calls `refresh` every AUTO_REFRESH_MS while `enabled` and the tab is visible.
// Pauses while the tab is hidden; when the tab becomes visible again it refreshes right away
// if at least one interval has passed since the last refresh, then keeps the regular cadence.
export function useAutoRefresh(enabled: boolean, refresh: () => void) {
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    let lastRun = Date.now();

    const run = () => {
      lastRun = Date.now();
      refreshRef.current();
    };
    const start = () => {
      if (timer === null) timer = setInterval(run, AUTO_REFRESH_MS);
    };
    const stop = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const onVisibility = () => {
      if (document.hidden) {
        stop();
        return;
      }
      if (Date.now() - lastRun >= AUTO_REFRESH_MS) run();
      start();
    };

    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled]);
}
