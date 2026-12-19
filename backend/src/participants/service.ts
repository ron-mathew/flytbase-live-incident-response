import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { Participant, ParticipantRole } from '@cockpit/protocol';
import { hashSessionToken, toParticipant, type IncidentRow, type ParticipantRow } from '../auth/middleware.js';
import { appendEvent } from '../events/service.js';

export interface JoinIncidentInput {
  inviteToken: string;
  displayName: string;
  role?: ParticipantRole;
}

export interface JoinIncidentResult {
  participant: Participant;
  sessionToken: string;
}

function constantTimeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function joinIncident(
  db: Database.Database,
  incidentId: string,
  input: JoinIncidentInput
): { ok: true; data: JoinIncidentResult } | { ok: false; status: number; error: string } {
  const incident = db.prepare('SELECT * FROM incidents WHERE id = ?').get(incidentId) as
    | IncidentRow
    | undefined;

  if (!incident) {
    return { ok: false, status: 404, error: 'incident not found' };
  }
  if (incident.status !== 'active') {
    return { ok: false, status: 403, error: 'incident is closed' };
  }
  if (!constantTimeMatch(input.inviteToken, incident.invite_token)) {
    return { ok: false, status: 403, error: 'invalid invite token' };
  }

  const role: ParticipantRole = input.role ?? 'responder';
  const tx = db.transaction(() => {
    const participantId = randomUUID();
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = hashSessionToken(rawToken);
    const now = Date.now();

    db.prepare(
      `INSERT INTO participants
         (id, incident_id, display_name, role, session_token_hash, joined_at, last_seen, connected)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
    ).run(participantId, incidentId, input.displayName, role, tokenHash, now, now);

    appendEvent(db, incidentId, 'participant_joined', participantId, {
      displayName: input.displayName,
      role,
    });

    const participant: Participant = {
      id: participantId,
      incident_id: incidentId,
      display_name: input.displayName,
      role,
      joined_at: now,
      left_at: null,
      last_seen: now,
      connected: true,
    };

    return { participant, sessionToken: rawToken };
  });

  return { ok: true, data: tx() };
}

export function rejoinIncident(db: Database.Database, participantId: string): Participant {
  const now = Date.now();
  db.prepare('UPDATE participants SET last_seen = ?, connected = 1 WHERE id = ? AND left_at IS NULL').run(
    now,
    participantId
  );
  const row = db.prepare('SELECT * FROM participants WHERE id = ?').get(participantId) as ParticipantRow;
  return toParticipant(row);
}

export function leaveIncident(db: Database.Database, incidentId: string, participantId: string): void {
  const tx = db.transaction(() => {
    const now = Date.now();
    db.prepare('UPDATE participants SET left_at = ?, connected = 0, last_seen = ? WHERE id = ?').run(
      now,
      now,
      participantId
    );
    appendEvent(db, incidentId, 'participant_left', participantId, {});
  });
  tx();
}

export function listParticipants(db: Database.Database, incidentId: string): Participant[] {
  const rows = db
    .prepare('SELECT * FROM participants WHERE incident_id = ? ORDER BY joined_at ASC')
    .all(incidentId) as ParticipantRow[];
  return rows.map(toParticipant);
}
