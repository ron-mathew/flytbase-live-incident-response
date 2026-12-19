import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useTelemetryStore } from '../store/telemetry.store';
import { IncidentVideoTile, clampVideoWidth, VIDEO_SIZE } from './IncidentVideoTile';

const { playWhep } = vi.hoisted(() => ({ playWhep: vi.fn(() => vi.fn()) }));
vi.mock('./whep', () => ({ playWhep }));

afterEach(() => {
  cleanup();
  useTelemetryStore.getState().reset();
  playWhep.mockClear();
});

describe('IncidentVideoTile resizing', () => {
  it('clamps dimensions to panel and viewport bounds while maintaining 16:9 sizing', () => {
    expect(clampVideoWidth(1000, 500, 400)).toBeLessThanOrEqual(476);
    expect(clampVideoWidth(1000, 1000, 200)).toBeLessThanOrEqual(263);
    expect(clampVideoWidth(100, 1000, 500)).toBe(VIDEO_SIZE.min);
    expect(clampVideoWidth(1000, 1200, 900)).toBe(VIDEO_SIZE.max);
  });

  it('resizes with the visible handle without restarting the WHEP stream', () => {
    useTelemetryStore.getState().applyPayload('drone-1', 'video', { enabled: true, url: 'http://localhost:8889/drone-1/whep' });
    const { container } = render(<IncidentVideoTile droneId="drone-1" />);
    const tile = screen.getByTestId('incident-video-tile');
    Object.defineProperty(tile.parentElement, 'getBoundingClientRect', { value: () => ({ width: 900, height: 700, top: 0, right: 900, bottom: 700, left: 0, x: 0, y: 0, toJSON() {} }) });
    Object.defineProperty(tile, 'getBoundingClientRect', { value: () => ({ width: 320, height: 232, top: 0, right: 320, bottom: 232, left: 0, x: 0, y: 0, toJSON() {} }) });
    const video = container.querySelector('video');
    const handle = screen.getByRole('button', { name: 'Resize video panel' });
    const pointerEvent = (type: string, x: number, y: number) => {
      const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
      fireEvent(type === 'pointerdown' ? handle : window, event);
    };
    pointerEvent('pointerdown', 100, 100);
    pointerEvent('pointermove', 180, 100);
    pointerEvent('pointerup', 180, 100);

    expect(tile).toHaveStyle({ width: '400px' });
    expect(container.querySelector('video')).toBe(video);
    expect(playWhep).toHaveBeenCalledTimes(1);
  });

  it('supports compact sizing with keyboard controls', () => {
    useTelemetryStore.getState().applyPayload('drone-1', 'video', { enabled: true, url: 'http://localhost:8889/drone-1/whep' });
    render(<IncidentVideoTile droneId="drone-1" />);
    const tile = screen.getByTestId('incident-video-tile');
    Object.defineProperty(tile.parentElement, 'getBoundingClientRect', { value: () => ({ width: 900, height: 700, top: 0, right: 900, bottom: 700, left: 0, x: 0, y: 0, toJSON() {} }) });
    const handle = screen.getByRole('button', { name: 'Resize video panel' });
    expect(handle).toHaveAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight');
    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(tile).toHaveStyle({ width: '296px' });
    expect(playWhep).toHaveBeenCalledTimes(1);
  });

  it('clears an interrupted pointer resize on pointercancel', () => {
    render(<IncidentVideoTile droneId="drone-1" />);
    const tile = screen.getByTestId('incident-video-tile');
    Object.defineProperty(tile.parentElement, 'getBoundingClientRect', { value: () => ({ width: 900, height: 700, top: 0, right: 900, bottom: 700, left: 0, x: 0, y: 0, toJSON() {} }) });
    Object.defineProperty(tile, 'getBoundingClientRect', { value: () => ({ width: 320, height: 232, top: 0, right: 320, bottom: 232, left: 0, x: 0, y: 0, toJSON() {} }) });
    const handle = screen.getByRole('button', { name: 'Resize video panel' });
    fireEvent(handle, new MouseEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 100 }));
    fireEvent(window, new MouseEvent('pointercancel', { bubbles: true }));
    fireEvent(window, new MouseEvent('pointermove', { bubbles: true, clientX: 180, clientY: 100 }));
    expect(tile).toHaveStyle({ width: '320px' });
  });
});
