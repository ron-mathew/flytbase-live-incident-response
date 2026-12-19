import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  getStoredSessionToken,
  incidentsApi,
  storeSessionToken,
  type IncidentSummary,
} from '../api/incidents';
import { TESTIDS } from '../testids';

export function IncidentListPage() {
  const navigate = useNavigate();
  const [incidents, setIncidents] = useState<IncidentSummary[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = async () => {
    try {
      const res = await incidentsApi.list();
      setIncidents(res.incidents);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !displayName.trim() || creating) return;
    setCreating(true);
    setError(null);
    try {
      const res = await incidentsApi.create({
        name: name.trim(),
        description: description.trim(),
        displayName: displayName.trim(),
      });
      storeSessionToken(res.incident.id, res.sessionToken);
      navigate(`/incidents/${res.incident.id}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="page-shell">
      <header className="incident-header">
        <div className="incident-header-left">
          <Link className="incident-back" to="/">
            ← Cockpit
          </Link>
          <h1 className="incident-title">Live Incident Response</h1>
        </div>
      </header>

      <div className="page-grid">
        <section className="panel">
          <h2 className="panel-title">Create New Incident</h2>
          {error && <div className="error-banner">{error}</div>}
          <form className="incident-form" onSubmit={handleCreate}>
            <input
              type="text"
              data-testid={TESTIDS.incidentCreateName}
              placeholder="Incident name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
            <input
              type="text"
              placeholder="Description (optional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <input
              type="text"
              data-testid={TESTIDS.incidentCreateDisplayName}
              placeholder="Your display name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
            />
            <button
              type="submit"
              className="btn-primary"
              data-testid={TESTIDS.incidentCreateSubmit}
              disabled={creating || !name.trim() || !displayName.trim()}
            >
              {creating ? 'Creating…' : 'Create Incident'}
            </button>
          </form>
        </section>

        <section className="panel" data-testid={TESTIDS.incidentList}>
          <h2 className="panel-title">
            <span>Incidents ({incidents.length})</span>
          </h2>
          {incidents.length === 0 ? (
            <div className="muted">No incidents yet. Create one to start collaborating.</div>
          ) : (
            <ul className="incident-list">
              {incidents.map((inc) => {
                const hasToken = !!getStoredSessionToken(inc.id);
                return (
                  <li key={inc.id} className="incident-list-row">
                    <div>
                      <strong>{inc.name}</strong>
                      <div className="muted">{inc.description || 'No description'}</div>
                    </div>
                    <div className="incident-list-actions">
                      <span className={`pill pill-${inc.status}`}>{inc.status}</span>
                      {hasToken ? (
                        <>
                          <Link className="btn-secondary" to={`/incidents/${inc.id}`}>
                            Open
                          </Link>
                          <Link className="btn-secondary" to={`/incidents/${inc.id}/history`}>
                            History
                          </Link>
                        </>
                      ) : (
                        <Link className="btn-secondary" to={`/incidents/${inc.id}/join`}>
                          Join
                        </Link>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
