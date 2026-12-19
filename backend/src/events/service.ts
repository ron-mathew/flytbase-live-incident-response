import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { IncidentEvent } from '@cockpit/protocol';

/**
 * This module is correct only within a single Node.js process. The in-memory
 * `seqCounters` map is not shared across worker threads, cluster forks, or
 * multiple backend replicas. The assignment scope (single Docker container,
 * single process) satisfies this constraint. If horizontal scaling is added in
 * the future, the counter must be replaced with a DB-level sequence or a
 * distributed counter.
 */
const seqCounters = new Map<string, number>();

export function initSeqCounters(db: Database.Database): void {
  seqCounters.clear();
  const rows = db
    .prepare('SELECT incident_id, MAX(seq) as max_seq FROM incident_events GROUP BY incident_id')
    .all() as Array<{ incident_id: string; max_seq: number }>;
  for (const r of rows) {
    seqCounters.set(r.incident_id, r.max_seq);
  }
}

export function getLastSeq(incidentId: string): number {
  return seqCounters.get(incidentId) ?? 0;
}

/**
 * Synchronous, append-only event writer.
 * Allocates `seq`, inserts into SQLite, and updates `seqCounters` only after INSERT succeeds.
 */
export function appendEvent(
  db: Database.Database,
  incidentId: string,
  kind: string,
  actorId: string | null,
  payload: Record<string, unknown>
): IncidentEvent {
  const nextSeq = (seqCounters.get(incidentId) ?? 0) + 1;
  const event: IncidentEvent = {
    id: randomUUID(),
    incident_id: incidentId,
    seq: nextSeq,
    kind,
    actor_id: actorId,
    payload,
    created_at: Date.now(),
  };

  db.prepare(
    `INSERT INTO incident_events (id, incident_id, seq, kind, actor_id, payload, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    event.id,
    event.incident_id,
    event.seq,
    event.kind,
    event.actor_id,
    JSON.stringify(event.payload),
    event.created_at
  );

  seqCounters.set(incidentId, nextSeq);
  return event;
}

interface RawEventRow {
  id: string;
  incident_id: string;
  seq: number;
  kind: string;
  actor_id: string | null;
  payload: string;
  created_at: number;
}

export function getEvents(db: Database.Database, incidentId: string, afterSeq = 0): IncidentEvent[] {
  const rows = db
    .prepare(
      `SELECT id, incident_id, seq, kind, actor_id, payload, created_at
       FROM incident_events
       WHERE incident_id = ? AND seq > ?
       ORDER BY seq ASC`
    )
    .all(incidentId, afterSeq) as RawEventRow[];

  return rows.map((r) => ({
    id: r.id,
    incident_id: r.incident_id,
    seq: r.seq,
    kind: r.kind,
    actor_id: r.actor_id,
    payload: JSON.parse(r.payload) as Record<string, unknown>,
    created_at: r.created_at,
  }));
}
