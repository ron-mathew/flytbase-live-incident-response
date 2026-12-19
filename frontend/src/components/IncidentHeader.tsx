import { Link } from 'react-router-dom';
import type { Incident } from '@cockpit/protocol';
import type { IncidentSocketStatus } from '../store/incident.store';
import { TESTIDS } from '../testids';

export interface IncidentHeaderProps {
  incident: Incident;
  socketStatus: IncidentSocketStatus;
  isCreator: boolean;
  onClose?: () => void;
  onLeave?: () => void;
}

export function IncidentHeader({
  incident,
  socketStatus,
  isCreator,
  onClose,
  onLeave,
}: IncidentHeaderProps) {
  const inviteUrl = `${window.location.origin}/incidents/${incident.id}/join?token=${encodeURIComponent(
    incident.invite_token
  )}`;

  const copyInvite = () => {
    void navigator.clipboard?.writeText(inviteUrl).catch(() => undefined);
  };

  return (
    <header className="incident-header" data-testid={TESTIDS.incidentHeader}>
      <div className="incident-header-left">
        <Link className="incident-back" to="/incidents">
          ← Incidents
        </Link>
        <h1 className="incident-title">{incident.name}</h1>
        <span
          className={`pill pill-${incident.status}`}
          data-testid={TESTIDS.incidentStatus}
        >
          {incident.status}
        </span>
        <span
          className={`socket-pill socket-${socketStatus}`}
          data-testid={TESTIDS.incidentSocketStatus}
        >
          {socketStatus}
        </span>
      </div>
      <div className="incident-header-actions">
        {incident.status === 'active' && (
          <button
            type="button"
            className="btn-secondary"
            data-testid={TESTIDS.incidentInviteLink}
            onClick={copyInvite}
            title={inviteUrl}
          >
            Copy invite link
          </button>
        )}
        <Link className="btn-secondary" to={`/incidents/${incident.id}/history`}>
          History
        </Link>
        {incident.status === 'active' && onLeave && (
          <button
            type="button"
            className="btn-secondary"
            data-testid={TESTIDS.incidentLeaveBtn}
            onClick={onLeave}
          >
            Leave
          </button>
        )}
        {incident.status === 'active' && isCreator && onClose && (
          <button
            type="button"
            className="btn-danger"
            data-testid={TESTIDS.incidentCloseBtn}
            onClick={onClose}
          >
            Close incident
          </button>
        )}
      </div>
    </header>
  );
}
