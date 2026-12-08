import { useEffect, useState } from 'react';
import { getAssistantObservations } from '../api/client';

export const ATTENTION_REFRESH_EVENT = 'goalroute:attention-refresh';
const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

/** Foreground-only, user-scoped indicator; failures never retain a stale count. */
export function useGoalAttention(enabled: boolean, dataVersion: unknown): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let current = true;
    let sequence = 0;
    if (!enabled) { setCount(null); return; }
    function refresh() {
      if (document.visibilityState === 'hidden') return;
      const request = ++sequence;
      void getAssistantObservations().then(result => {
        if (current && request === sequence) setCount(result.items.length);
      }).catch(() => { if (current && request === sequence) setCount(null); });
    }
    function onVisibility() { if (document.visibilityState === 'visible') refresh(); }
    refresh();
    const timer = window.setInterval(refresh, REFRESH_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener(ATTENTION_REFRESH_EVENT, refresh);
    return () => {
      current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener(ATTENTION_REFRESH_EVENT, refresh);
    };
  }, [enabled, dataVersion]);
  return count;
}
