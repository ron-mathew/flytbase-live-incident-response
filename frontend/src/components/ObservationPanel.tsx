import { useState, type FormEvent } from 'react';
import type { Observation } from '@cockpit/protocol';
import { TESTIDS } from '../testids';

export interface ObservationPanelProps {
  observations: Observation[];
  readOnly: boolean;
  onCreate: (input: {
    content: string;
    latitude: number | null;
    longitude: number | null;
  }) => Promise<void>;
}

export function ObservationPanel({ observations, readOnly, onCreate }: ObservationPanelProps) {
  const [content, setContent] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = content.trim();
    if (!trimmed || readOnly || saving) return;
    const latNum = lat.trim() ? Number(lat) : null;
    const lngNum = lng.trim() ? Number(lng) : null;
    setSaving(true);
    try {
      await onCreate({
        content: trimmed,
        latitude: latNum !== null && Number.isFinite(latNum) ? latNum : null,
        longitude: lngNum !== null && Number.isFinite(lngNum) ? lngNum : null,
      });
      setContent('');
      setLat('');
      setLng('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="panel" data-testid={TESTIDS.observationPanel}>
      <h2 className="panel-title">
        <span>Observations</span>
      </h2>
      <div className="observation-feed">
        {observations.length === 0 ? (
          <div className="muted">No observations recorded.</div>
        ) : (
          observations.map((o) => (
            <div key={o.id} className="observation-item">
              <div className="message-meta">
                <strong>{o.author_name}</strong>
                <span className="muted">{new Date(o.created_at).toLocaleTimeString()}</span>
              </div>
              <div className="message-body">{o.content}</div>
              {o.latitude !== null && o.longitude !== null && (
                <div className="muted observation-coords">
                  {o.latitude.toFixed(5)}, {o.longitude.toFixed(5)}
                </div>
              )}
            </div>
          ))
        )}
      </div>
      {!readOnly && (
        <form className="incident-form" onSubmit={handleSubmit}>
          <input
            type="text"
            data-testid={TESTIDS.observationInput}
            placeholder="Log an observation..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
          <div className="coord-row">
            <input
              type="number"
              step="any"
              data-testid={TESTIDS.observationLat}
              placeholder="Lat (opt)"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
            />
            <input
              type="number"
              step="any"
              data-testid={TESTIDS.observationLng}
              placeholder="Lng (opt)"
              value={lng}
              onChange={(e) => setLng(e.target.value)}
            />
          </div>
          <button
            type="submit"
            className="btn-primary"
            data-testid={TESTIDS.observationSubmitBtn}
            disabled={saving || !content.trim()}
          >
            Add observation
          </button>
        </form>
      )}
    </section>
  );
}
