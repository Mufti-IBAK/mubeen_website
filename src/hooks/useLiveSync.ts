"use client";

import { useEffect, useRef } from "react";

/**
 * Subscribes to BOM/DOM lifecycle events (window focus, document visibilitychange,
 * and network online recovery) so dynamic client views stay in sync with admin
 * changes and payment completions immediately when a user returns to the tab.
 */
export function useLiveSync(onSync: () => void, minIntervalMs = 2500) {
  const cbRef = useRef(onSync);
  const lastRunRef = useRef(0);

  useEffect(() => {
    cbRef.current = onSync;
  }, [onSync]);

  useEffect(() => {
    const trigger = () => {
      const now = Date.now();
      if (now - lastRunRef.current < minIntervalMs) return;
      lastRunRef.current = now;
      cbRef.current();
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        trigger();
      }
    };

    window.addEventListener("focus", trigger);
    window.addEventListener("online", trigger);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.removeEventListener("focus", trigger);
      window.removeEventListener("online", trigger);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [minIntervalMs]);
}
