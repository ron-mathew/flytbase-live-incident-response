import type { Participant } from '@cockpit/protocol';
import { TESTIDS } from '../testids';

export interface ParticipantListProps {
  participants: Participant[];
  currentParticipantId: string | null;
}

export function ParticipantList({ participants, currentParticipantId }: ParticipantListProps) {
  return (
    <section className="panel" data-testid={TESTIDS.participantList}>
      <h2 className="panel-title">
        <span>Participants ({participants.length})</span>
      </h2>
      <ul className="incident-list">
        {participants.map((p) => {
          const presence = p.left_at !== null ? 'left' : p.connected ? 'online' : 'offline';
          return (
            <li key={p.id} className="participant-row">
              <span className={`presence-dot presence-${presence}`} aria-label={presence} />
              <span className="participant-name">
                {p.display_name}
                {p.id === currentParticipantId ? ' (you)' : ''}
              </span>
              <span className="participant-role muted">{p.role}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
