import { create } from 'zustand';
import type { FreshnessState, TelemetryAttribute } from '@cockpit/protocol';
import { config } from '../config';

export interface FreshnessEntry {
  receivedAt: number;
  sourceTimestamp?: number;
}

export function computeFreshnessState(
  entry: FreshnessEntry | undefined,
  now: number,
  thresholds = config.freshnessThresholds
): FreshnessState {
  if (!entry) return 'unavailable';
  const age = Math.max(0, now - entry.receivedAt);
  if (age >= thresholds.disconnectedMs) return 'unavailable';
  if (age >= thresholds.staleMs) return 'disconnected';
  if (age >= thresholds.delayedMs) return 'stale';
  if (age >= thresholds.liveMs) return 'delayed';
  if (entry.sourceTimestamp !== undefined) {
    const sourceAge = Math.max(0, now - entry.sourceTimestamp);
    if (sourceAge >= thresholds.liveMs) return 'delayed';
  }
  return 'live';
}

export interface VideoFreshnessInput {
  enabled: boolean;
  whepState: 'connecting' | 'playing' | 'reconnecting';
  stalledMs: number;
  reconnectingForMs: number;
}

export function computeVideoFreshness(input: VideoFreshnessInput): FreshnessState {
  if (!input.enabled) return 'unavailable';
  if (input.whepState === 'reconnecting') {
    if (input.reconnectingForMs >= 30000) return 'unavailable';
    if (input.reconnectingForMs >= 10000) return 'disconnected';
    return 'stale';
  }
  if (input.whepState === 'connecting') {
    return input.reconnectingForMs >= 10000 ? 'disconnected' : 'delayed';
  }
  // Playing: never report LIVE when frames are stalled.
  if (input.stalledMs >= 4000) return 'stale';
  if (input.stalledMs >= 1500) return 'delayed';
  return 'live';
}

export interface FreshnessStore {
  entries: Record<string, Partial<Record<TelemetryAttribute, FreshnessEntry>>>;
  record: (
    deviceId: string,
    attribute: TelemetryAttribute,
    receivedAt?: number,
    sourceTimestamp?: number
  ) => void;
  removeDevice: (deviceId: string) => void;
  reset: () => void;
}

export const useFreshnessStore = create<FreshnessStore>((set) => ({
  entries: {},

  record(deviceId, attribute, receivedAt = Date.now(), sourceTimestamp) {
    set((s) => ({
      entries: {
        ...s.entries,
        [deviceId]: {
          ...(s.entries[deviceId] ?? {}),
          [attribute]: { receivedAt, sourceTimestamp },
        },
      },
    }));
  },

  removeDevice(deviceId) {
    set((s) => {
      if (!(deviceId in s.entries)) return s;
      const next = { ...s.entries };
      delete next[deviceId];
      return { entries: next };
    });
  },

  reset() {
    set({ entries: {} });
  },
}));
