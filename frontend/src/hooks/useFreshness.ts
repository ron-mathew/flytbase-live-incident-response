import { useEffect, useState } from 'react';
import type { FreshnessState, TelemetryAttribute } from '@cockpit/protocol';
import { computeFreshnessState, useFreshnessStore } from '../store/freshness.store';

export function useNow(intervalMs = 500): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function useFreshness(
  deviceId: string | undefined,
  attribute: TelemetryAttribute
): FreshnessState {
  const entry = useFreshnessStore((s) =>
    deviceId ? s.entries[deviceId]?.[attribute] : undefined
  );
  const now = useNow(500);
  if (!deviceId) return 'unavailable';
  return computeFreshnessState(entry, now);
}
