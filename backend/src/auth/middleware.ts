import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type Database from 'better-sqlite3';
import type { Incident, IncidentStatus, Participant, ParticipantRole } from '@cockpit/protocol';

export interface ParticipantRow {
  id: string;
  incident_id: string;
  display_name: string;
  role: ParticipantRole;
  session_token_hash: string;
  joined_at: number;
  left_at: number | null;
  last_seen: number;
  connected: number;
}

export interface IncidentRow {
  id: string;
  name: string;
  description: string;
  status: IncidentStatus;
  created_at: number;
  closed_at: number | null;
  invite_token: string;
  creator_id: string;
}

export interface AuthContext {
  participant: Participant;
  incident: Incident;
}

export function hashSessionToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export function toParticipant(row: ParticipantRow): Participant {
  return {
    id: row.id,
    incident_id: row.incident_id,
    display_name: row.display_name,
    role: row.role,
    joined_at: row.joined_at,
    left_at: row.left_at,
    last_seen: row.last_seen,
    connected: row.connected === 1,
  };
}

export function getAuthContext(res: Response): AuthContext {
  const ctx = res.locals.auth as AuthContext | undefined;
  if (!ctx) {
    throw new Error('AuthContext missing: requireParticipant middleware was not executed');
  }
  return ctx;
}

/**
 * Validates `X-Session-Token` against `participants.session_token_hash` where `left_at IS NULL`.
 * If `:id` route param is present, verifies the participant belongs to that incident.
 */
export function requireParticipant(sqlite: Database.Database) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const rawToken = req.header('X-Session-Token');
    if (typeof rawToken !== 'string' || rawToken.trim().length === 0) {
      res.status(401).json({ error: 'missing X-Session-Token header' });
      return;
    }

    const tokenHash = hashSessionToken(rawToken);
    const pRow = sqlite
      .prepare('SELECT * FROM participants WHERE session_token_hash = ?')
      .get(tokenHash) as ParticipantRow | undefined;

    if (!pRow) {
      res.status(401).json({ error: 'invalid session token' });
      return;
    }

    if (pRow.left_at !== null) {
      res.status(403).json({ error: 'participant has left the incident' });
      return;
    }

    const targetIncidentId = req.params.id;
    if (targetIncidentId && pRow.incident_id !== targetIncidentId) {
      res.status(403).json({ error: 'session token does not belong to this incident' });
      return;
    }

    const iRow = sqlite
      .prepare('SELECT * FROM incidents WHERE id = ?')
      .get(pRow.incident_id) as IncidentRow | undefined;

    if (!iRow) {
      res.status(404).json({ error: 'incident not found' });
      return;
    }

    res.locals.auth = {
      participant: toParticipant(pRow),
      incident: iRow,
    } satisfies AuthContext;
    next();
  };
}

export function requireActiveIncident(_req: Request, res: Response, next: NextFunction): void {
  const { incident } = getAuthContext(res);
  if (incident.status !== 'active') {
    res.status(403).json({ error: 'incident is closed' });
    return;
  }
  next();
}

export function requireRole(allowed: ParticipantRole[]) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const { participant } = getAuthContext(res);
    if (!allowed.includes(participant.role)) {
      res.status(403).json({ error: 'insufficient role' });
      return;
    }
    next();
  };
}

export function requireCreator(_req: Request, res: Response, next: NextFunction): void {
  const { participant, incident } = getAuthContext(res);
  if (participant.id !== incident.creator_id) {
    res.status(403).json({ error: 'only the incident creator can perform this action' });
    return;
  }
  next();
}
