import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { ParticipantRole } from '@cockpit/protocol';
import { incidentsApi, storeSessionToken } from '../api/incidents';
import { TESTIDS } from '../testids';

export function JoinPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [inviteToken, setInviteToken] = useState(searchParams.get('token') ?? '');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<ParticipantRole>('responder');
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!id || !inviteToken.trim() || !displayName.trim() || joining) return;
    setJoining(true);
    setError(null);
    try {
      const res = await incidentsApi.join(id, {
        inviteToken: inviteToken.trim(),
        displayName: displayName.trim(),
        role,
      });
      storeSessionToken(id, res.sessionToken);
      navigate(`/incidents/${id}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="page-shell">
      <header className="incident-header">
        <div className="incident-header-left">
          <Link className="incident-back" to="/incidents">
            ← Incidents
          </Link>
          <h1 className="incident-title">Join Incident</h1>
        </div>
      </header>

      <section className="panel join-card">
        <h2 className="panel-title">Enter Responder Details</h2>
        {error && <div className="error-banner">{error}</div>}
        <form className="incident-form" onSubmit={handleSubmit}>
          <input
            type="text"
            placeholder="Invite token"
            value={inviteToken}
            onChange={(e) => setInviteToken(e.target.value)}
            required
          />
          <input
            type="text"
            data-testid={TESTIDS.incidentJoinName}
            placeholder="Your display name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
          />
          <select
            data-testid={TESTIDS.incidentJoinRole}
            value={role}
            onChange={(e) => setRole(e.target.value as ParticipantRole)}
          >
            <option value="responder">Responder</option>
            <option value="observer">Observer</option>
            <option value="commander">Commander</option>
          </select>
          <button
            type="submit"
            className="btn-primary"
            data-testid={TESTIDS.incidentJoinSubmit}
            disabled={joining || !inviteToken.trim() || !displayName.trim()}
          >
            {joining ? 'Joining…' : 'Join Incident Room'}
          </button>
        </form>
      </section>
    </div>
  );
}
