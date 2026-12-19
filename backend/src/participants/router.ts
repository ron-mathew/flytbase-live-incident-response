import { Router } from 'express';
import type Database from 'better-sqlite3';
import type { ParticipantRole } from '@cockpit/protocol';
import {
  getAuthContext,
  requireActiveIncident,
  requireParticipant,
} from '../auth/middleware.js';
import {
  joinIncident,
  leaveIncident,
  listParticipants,
  rejoinIncident,
} from './service.js';

export interface ParticipantsRouterDeps {
  db: Database.Database;
  onParticipantLeft: (incidentId: string, participantId: string) => void;
}

const VALID_ROLES: ParticipantRole[] = ['commander', 'responder', 'observer'];

export function participantsRouter(deps: ParticipantsRouterDeps): Router {
  const r = Router({ mergeParams: true });
  const auth = requireParticipant(deps.db);

  r.post('/:id/join', (req, res) => {
    const body = req.body as Record<string, unknown>;
    if (
      typeof body?.inviteToken !== 'string' ||
      body.inviteToken.trim().length === 0 ||
      typeof body?.displayName !== 'string' ||
      body.displayName.trim().length === 0
    ) {
      res.status(400).json({ error: 'inviteToken and displayName are required' });
      return;
    }

    let role: ParticipantRole | undefined;
    if (body.role !== undefined) {
      if (typeof body.role !== 'string' || !VALID_ROLES.includes(body.role as ParticipantRole)) {
        res.status(400).json({ error: 'invalid role' });
        return;
      }
      role = body.role as ParticipantRole;
    }

    const result = joinIncident(deps.db, req.params.id, {
      inviteToken: body.inviteToken,
      displayName: body.displayName.trim(),
      role,
    });

    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.status(201).json(result.data);
  });

  r.post('/:id/rejoin', auth, requireActiveIncident, (_req, res) => {
    const { participant, incident } = getAuthContext(res);
    const updated = rejoinIncident(deps.db, participant.id);
    res.json({
      participantId: updated.id,
      role: updated.role,
      incidentStatus: incident.status,
      participant: updated,
    });
  });

  r.post('/:id/leave', auth, (req, res) => {
    const { participant } = getAuthContext(res);
    leaveIncident(deps.db, req.params.id, participant.id);
    deps.onParticipantLeft(req.params.id, participant.id);
    res.json({ ok: true });
  });

  r.get('/:id/participants', auth, (req, res) => {
    res.json({ participants: listParticipants(deps.db, req.params.id) });
  });

  return r;
}
