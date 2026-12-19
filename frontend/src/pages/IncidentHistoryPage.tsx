import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { IncidentSnapshot } from '@cockpit/protocol';
import { getStoredSessionToken, incidentsApi } from '../api/incidents';
import { IncidentTimeline } from '../components/IncidentTimeline';
import { MessagePanel } from '../components/MessagePanel';
import { ObservationPanel } from '../components/ObservationPanel';
import { ParticipantList } from '../components/ParticipantList';
import { TESTIDS } from '../testids';

export function IncidentHistoryPage() {
  const { id } = useParams<{ id: string }>();
  const sessionToken = id ? getStoredSessionToken(id) : null;
  const [snapshot, setSnapshot] = useState<IncidentSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id || !sessionToken) return;
    let active = true;
    incidentsApi
      .history(id, sessionToken)
      .then((snap) => {
        if (active) setSnapshot(snap);
      })
      .catch((err) => {
        if (active) setError((err as Error).message);
      });
    return () => {
      active = false;
    };
  }, [id, sessionToken]);

  if (!id || !sessionToken) {
    return (
      <div className="page-shell">
        <section className="panel join-card">
          <h2 className="panel-title">Session Required</h2>
          <p className="muted">A valid participant session token is required to read incident history.</p>
          <Link className="btn-secondary" to="/incidents">
            Back to Incidents
          </Link>
        </section>
      </div>
    );
  }

  return (
    <div className="page-shell">
      <header className="incident-header">
        <div className="incident-header-left">
          <Link className="incident-back" to={`/incidents/${id}`}>
            ← Room
          </Link>
          <h1 className="incident-title">
            {snapshot ? `${snapshot.incident.name} — History` : 'Incident History'}
          </h1>
          {snapshot && (
            <span
              className={`pill pill-${snapshot.incident.status}`}
              data-testid={TESTIDS.incidentStatus}
            >
              {snapshot.incident.status} (read-only)
            </span>
          )}
        </div>
      </header>

      {error && <div className="error-banner">{error}</div>}
      {snapshot && (
        <div className="history-grid">
          <ParticipantList participants={snapshot.participants} currentParticipantId={null} />
          <MessagePanel
            messages={snapshot.messages}
            participants={snapshot.participants}
            currentParticipantId={null}
            readOnly
            onSend={async () => undefined}
          />
          <ObservationPanel
            observations={snapshot.observations}
            readOnly
            onCreate={async () => undefined}
          />
          <IncidentTimeline events={snapshot.events} />
        </div>
      )}
    </div>
  );
}
