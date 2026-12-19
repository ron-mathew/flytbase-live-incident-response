import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeFreshnessState,
  computeVideoFreshness,
  useFreshnessStore,
} from './freshness.store';

describe('freshness store & state calculation', () => {
  beforeEach(() => {
    useFreshnessStore.getState().reset();
  });

  it('maps telemetry age to live, delayed, stale, disconnected, and unavailable', () => {
    const t0 = 100_000;
    expect(computeFreshnessState(undefined, t0)).toBe('unavailable');
    expect(computeFreshnessState({ receivedAt: t0 }, t0 + 500)).toBe('live');
    expect(computeFreshnessState({ receivedAt: t0 }, t0 + 2000)).toBe('delayed');
    expect(computeFreshnessState({ receivedAt: t0 }, t0 + 5000)).toBe('stale');
    expect(computeFreshnessState({ receivedAt: t0 }, t0 + 16000)).toBe('disconnected');
    expect(computeFreshnessState({ receivedAt: t0 }, t0 + 35000)).toBe('unavailable');
  });

  it('marks recently received telemetry as delayed when sourceTimestamp is stale', () => {
    const now = 100_000;
    expect(
      computeFreshnessState({ receivedAt: now, sourceTimestamp: now - 3000 }, now)
    ).toBe('delayed');
  });

  it('never reports stalled, connecting, reconnecting, or disabled video as live', () => {
    expect(
      computeVideoFreshness({
        enabled: false,
        whepState: 'playing',
        stalledMs: 0,
        reconnectingForMs: 0,
      })
    ).toBe('unavailable');
    expect(
      computeVideoFreshness({
        enabled: true,
        whepState: 'playing',
        stalledMs: 0,
        reconnectingForMs: 0,
      })
    ).toBe('live');
    expect(
      computeVideoFreshness({
        enabled: true,
        whepState: 'playing',
        stalledMs: 2000,
        reconnectingForMs: 0,
      })
    ).toBe('delayed');
    expect(
      computeVideoFreshness({
        enabled: true,
        whepState: 'playing',
        stalledMs: 5000,
        reconnectingForMs: 0,
      })
    ).toBe('stale');
    expect(
      computeVideoFreshness({
        enabled: true,
        whepState: 'reconnecting',
        stalledMs: 0,
        reconnectingForMs: 12000,
      })
    ).toBe('disconnected');
    expect(
      computeVideoFreshness({
        enabled: true,
        whepState: 'reconnecting',
        stalledMs: 0,
        reconnectingForMs: 31000,
      })
    ).toBe('unavailable');
  });

  it('records and removes per-device freshness entries', () => {
    useFreshnessStore.getState().record('drone-1', 'battery', 1000);
    expect(useFreshnessStore.getState().entries['drone-1']?.battery?.receivedAt).toBe(1000);
    useFreshnessStore.getState().removeDevice('drone-1');
    expect(useFreshnessStore.getState().entries['drone-1']).toBeUndefined();
  });
});
