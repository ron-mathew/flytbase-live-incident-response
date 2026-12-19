import { describe, expect, it } from 'vitest';
import {
  formatObservationLabel,
  isOverlayEntityId,
  shouldLoadWorldTerrain,
} from './CesiumMap';

describe('CesiumMap helpers', () => {
  it('only requests Cesium World Terrain when mapTerrain is world and an ionToken is configured', () => {
    expect(shouldLoadWorldTerrain('world', '')).toBe(false);
    expect(shouldLoadWorldTerrain('world', '   ')).toBe(false);
    expect(shouldLoadWorldTerrain('flat', 'real-token')).toBe(false);
    expect(shouldLoadWorldTerrain('world', 'real-token')).toBe(true);
  });

  it('distinguishes overlay entities so drone sync never deletes participant or observation pins', () => {
    expect(isOverlayEntityId('participant:p-1')).toBe(true);
    expect(isOverlayEntityId('observation:obs-1')).toBe(true);
    expect(isOverlayEntityId('drone-1')).toBe(false);
    expect(isOverlayEntityId('track:drone-1')).toBe(false);
  });

  it('truncates long observation labels cleanly', () => {
    expect(formatObservationLabel('Smoke near ridge')).toBe('Smoke near ridge');
    expect(formatObservationLabel('A very long emergency field observation note')).toBe(
      'A very long emergency…'
    );
  });
});
