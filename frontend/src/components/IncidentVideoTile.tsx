import { useCallback, useEffect, useRef, useState } from 'react';
import { computeVideoFreshness } from '../store/freshness.store';
import { useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';
import { playWhep, type WhepState } from './whep';

export interface IncidentVideoTileProps {
  droneId: string | null;
}

export const VIDEO_SIZE = { default: 320, min: 220, max: 560 } as const;

export function clampVideoWidth(width: number, containerWidth: number, containerHeight: number): number {
  const aspect = 16 / 9;
  const maxWidth = Math.max(1, Math.min(VIDEO_SIZE.max, containerWidth - 24, (containerHeight - 52) * aspect));
  const minWidth = Math.min(VIDEO_SIZE.min, maxWidth);
  return Math.round(Math.max(minWidth, Math.min(maxWidth, width)));
}

export function IncidentVideoTile({ droneId }: IncidentVideoTileProps) {
  const video = useTelemetryStore((s) => (droneId ? s.data[droneId]?.video : undefined));
  const videoRef = useRef<HTMLVideoElement>(null);
  const [whepState, setWhepState] = useState<WhepState>('connecting');
  const [stalledMs, setStalledMs] = useState(0);
  const [reconnectingForMs, setReconnectingForMs] = useState(0);
  const [videoWidth, setVideoWidth] = useState<number>(VIDEO_SIZE.default);
  const resizeStart = useRef<{ x: number; y: number; width: number } | null>(null);
  const tileRef = useRef<HTMLDivElement>(null);

  const lastTimeRef = useRef(-1);
  const lastProgressRef = useRef(Date.now());
  const nonLiveSinceRef = useRef<number | null>(Date.now());

  const enabled = !!droneId && video?.enabled === true && !!video.url;

  const resize = useCallback((clientX: number, clientY: number) => {
    if (!resizeStart.current || !tileRef.current?.parentElement) return;
    const bounds = tileRef.current.parentElement.getBoundingClientRect();
    const dx = clientX - resizeStart.current.x;
    const dy = clientY - resizeStart.current.y;
    const delta = Math.abs(dx) >= Math.abs(dy * (16 / 9)) ? dx : dy * (16 / 9);
    const width = clampVideoWidth(resizeStart.current.width + delta, bounds.width, bounds.height);
    setVideoWidth(width);
  }, []);

  useEffect(() => {
    const onMove = (event: PointerEvent) => resize(event.clientX, event.clientY);
    const onUp = () => { resizeStart.current = null; };
    const onCancel = () => { resizeStart.current = null; };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
  }, [resize]);

  useEffect(() => {
    const parent = tileRef.current?.parentElement;
    if (!parent || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      setVideoWidth((width) => clampVideoWidth(width, entry.contentRect.width, entry.contentRect.height));
    });
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const el = videoRef.current;
    if (!enabled || !el || !video?.url) {
      setWhepState('connecting');
      setStalledMs(0);
      setReconnectingForMs(0);
      nonLiveSinceRef.current = null;
      return;
    }
    lastTimeRef.current = -1;
    lastProgressRef.current = Date.now();
    nonLiveSinceRef.current = Date.now();
    return playWhep(video.url, el, (next) => {
      setWhepState(next);
      if (next === 'playing') {
        nonLiveSinceRef.current = null;
        setReconnectingForMs(0);
      } else if (nonLiveSinceRef.current === null) {
        nonLiveSinceRef.current = Date.now();
      }
    });
  }, [enabled, video?.url]);

  useEffect(() => {
    if (!enabled) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      const el = videoRef.current;
      if (whepState === 'playing' && el) {
        if (el.currentTime !== lastTimeRef.current) {
          lastTimeRef.current = el.currentTime;
          lastProgressRef.current = now;
          setStalledMs(0);
        } else {
          setStalledMs(now - lastProgressRef.current);
        }
      } else if (nonLiveSinceRef.current !== null) {
        setReconnectingForMs(now - nonLiveSinceRef.current);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [enabled, whepState]);

  const freshness = computeVideoFreshness({
    enabled,
    whepState,
    stalledMs,
    reconnectingForMs,
  });

  return (
    <div ref={tileRef} className="video-tile" style={{ width: `${videoWidth}px` }} data-testid="incident-video-tile">
      <div className="video-header">
        <span>Video {droneId ? `· ${droneId}` : ''}</span>
        <span
          className={`freshness-badge freshness-${freshness}`}
          data-testid={TESTIDS.incidentVideoState}
        >
          {freshness}
        </span>
      </div>
      {enabled ? (
        <video
          data-state={whepState}
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className="video-player"
        />
      ) : (
        <div className="video-placeholder">
          {droneId ? 'Video unavailable' : 'No drone selected'}
        </div>
      )}
      <button
        type="button"
        className="video-resize-handle"
        aria-label="Resize video panel"
        title="Drag to resize video"
        aria-valuetext={`${videoWidth} pixels wide`}
        aria-keyshortcuts="ArrowLeft ArrowRight"
        onPointerDown={(event) => {
          event.preventDefault();
          resizeStart.current = { x: event.clientX, y: event.clientY, width: tileRef.current?.getBoundingClientRect().width ?? videoWidth };
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          const bounds = tileRef.current?.parentElement?.getBoundingClientRect();
          if (bounds) setVideoWidth((width) => clampVideoWidth(width + (event.key === 'ArrowRight' ? 24 : -24), bounds.width, bounds.height));
        }}
      ><span aria-hidden="true">⠿</span></button>
    </div>
  );
}
