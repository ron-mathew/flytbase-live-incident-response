import { randomBytes, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { Incident, IncidentSnapshot, Participant } from '@cockpit/protocol';
import { hashSessionToken, toParticipant, type IncidentRow, type ParticipantRow } from '../auth/middleware.js';
import { appendEvent, getEvents, getLastSeq } from '../events/service.js';
import { listMessages } from '../messages/service.js';
import { listObservations } from '../observations/service.js';

export interface CreateIncidentInput {
  name: string;
  description?: string;
  displayName: string;
}

export interface CreateIncidentResult {
  incident: Incident;
  participant: Participant;
  sessionToken: string;
  inviteToken: string;
}

export interface IncidentSummary {
  id: string;
  name: string;
  description: string;
  status: Incident['status'];
  created_at: number;
  closed_at: number | null;
  creator_id: string;
}

export function createIncident(db: Database.Database, input: CreateIncidentInput): CreateIncidentResult {
  const tx = db.transaction(() => {
    const incidentId = randomUUID();
    const participantId = randomUUID();
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = hashSessionToken(rawToken);
    const inviteToken = randomBytes(16).toString('base64url');
    const now = Date.now();
    const description = input.description ?? '';

    db.prepare(
      `INSERT INTO incidents (id, name, description, status, created_at, invite_token, creator_id)
       VALUES (?, ?, ?, 'active', ?, ?, '')`
    ).run(incidentId, input.name, description, now, inviteToken);

    db.prepare(
      `INSERT INTO participants
         (id, incident_id, display_name, role, session_token_hash, joined_at, last_seen, connected)
       VALUES (?, ?, ?, 'commander', ?, ?, ?, 1)`
    ).run(participantId, incidentId, input.displayName, tokenHash, now, now);

    db.prepare('UPDATE incidents SET creator_id = ? WHERE id = ?').run(participantId, incidentId);

    appendEvent(db, incidentId, 'incident_created', participantId, { name: input.name });

    const incident: Incident = {
      id: incidentId,
      name: input.name,
      description,
      status: 'active',
      created_at: now,
      closed_at: null,
      invite_token: inviteToken,
      creator_id: participantId,
    };

    const participant: Participant = {
      id: participantId,
      incident_id: incidentId,
      display_name: input.displayName,
      role: 'commander',
      joined_at: now,
      left_at: null,
      last_seen: now,
      connected: true,
    };

    return { incident, participant, sessionToken: rawToken, inviteToken };
  });

  return tx();
}

export function listIncidents(db: Database.Database): IncidentSummary[] {
  return db
    .prepare(
      `SELECT id, name, description, status, created_at, closed_at, creator_id
       FROM incidents
       ORDER BY created_at DESC`
    )
    .all() as IncidentSummary[];
}

export function getIncidentById(db: Database.Database, incidentId: string): Incident | null {
  const row = db.prepare('SELECT * FROM incidents WHERE id = ?').get(incidentId) as
    | IncidentRow
    | undefined;
  return row ?? null;
}

export function closeIncident(db: Database.Database, incidentId: string, actorId: string): Incident {
  const tx = db.transaction(() => {
    const now = Date.now();
    db.prepare(`UPDATE incidents SET status = 'closed', closed_at = ? WHERE id = ?`).run(
      now,
      incidentId
    );
    appendEvent(db, incidentId, 'incident_closed', actorId, {});
    const updated = db.prepare('SELECT * FROM incidents WHERE id = ?').get(incidentId) as IncidentRow;
    return updated;
  });

  return tx();
}

export function getIncidentSnapshot(
  db: Database.Database,
  incidentId: string,
  participantId: string,
  afterSeq = 0
): IncidentSnapshot | null {
  const incident = getIncidentById(db, incidentId);
  if (!incident) return null;

  const participantRows = db
    .prepare('SELECT * FROM participants WHERE incident_id = ? ORDER BY joined_at ASC')
    .all(incidentId) as ParticipantRow[];

  const droneRows = db
    .prepare('SELECT drone_id FROM incident_drones WHERE incident_id = ? ORDER BY assigned_at ASC')
    .all(incidentId) as Array<{ drone_id: string }>;

  const events = getEvents(db, incidentId, afterSeq);
  const lastSeq = events.length > 0 ? events[events.length - 1].seq : getLastSeq(incidentId);

  return {
    incident,
    participants: participantRows.map(toParticipant),
    messages: listMessages(db, incidentId, participantId),
    observations: listObservations(db, incidentId),
    events,
    assignedDroneIds: droneRows.map((d) => d.drone_id),
    lastSeq,
  };
}
