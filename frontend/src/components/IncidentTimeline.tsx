import type { IncidentEvent } from '@cockpit/protocol';
import { TESTIDS } from '../testids';

export interface IncidentTimelineProps {
  events: IncidentEvent[];
}

export function IncidentTimeline({ events }: IncidentTimelineProps) {
  return (
    <section className="panel" data-testid={TESTIDS.incidentTimeline}>
      <h2 className="panel-title">
        <span>Event Timeline ({events.length})</span>
      </h2>
      <ol className="timeline-list">
        {events.length === 0 ? (
          <li className="muted">No events recorded.</li>
        ) : (
          events.map((ev) => (
            <li key={ev.id} className="timeline-row">
              <span className="timeline-seq">#{ev.seq}</span>
              <span className="timeline-kind">{ev.kind}</span>
              <span className="muted timeline-time">
                {new Date(ev.created_at).toLocaleTimeString()}
              </span>
            </li>
          ))
        )}
      </ol>
    </section>
  );
}
