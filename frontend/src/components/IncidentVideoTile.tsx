import { useEffect, useRef, useState } from 'react';
import { computeVideoFreshness } from '../store/freshness.store';
import { useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';
import { playWhep, type WhepState } from './whep';

export interface IncidentVideoTileProps {
  droneId: string | null;
}

export function IncidentVideoTile({ droneId }: IncidentVideoTileProps) {
  const video = useTelemetryStore((s) => (droneId ? s.data[droneId]?.video : undefined));
  const videoRef = useRef<HTMLVideoElement>(null);
  const [whepState, setWhepState] = useState<WhepState>('connecting');
  const [stalledMs, setStalledMs] = useState(0);
  const [reconnectingForMs, setReconnectingForMs] = useState(0);

  const lastTimeRef = useRef(-1);
  const lastProgressRef = useRef(Date.now());
  const nonLiveSinceRef = useRef<number | null>(Date.now());

  const enabled = !!droneId && video?.enabled === true && !!video.url;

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
    <div className="video-tile">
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
    </div>
  );
}
