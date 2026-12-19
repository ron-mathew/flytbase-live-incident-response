import { Router } from 'express';
import type Database from 'better-sqlite3';
import type { Observation } from '@cockpit/protocol';
import {
  getAuthContext,
  requireActiveIncident,
  requireParticipant,
} from '../auth/middleware.js';
import { createObservation, listObservations } from './service.js';

export interface ObservationsRouterDeps {
  db: Database.Database;
  onObservationCreated: (observation: Observation) => void;
}

export function observationsRouter(deps: ObservationsRouterDeps): Router {
  const r = Router({ mergeParams: true });
  const auth = requireParticipant(deps.db);

  r.get('/:id/observations', auth, (req, res) => {
    res.json({ observations: listObservations(deps.db, req.params.id) });
  });

  r.post('/:id/observations', auth, requireActiveIncident, (req, res) => {
    const body = req.body as Record<string, unknown>;
    if (typeof body?.content !== 'string' || body.content.trim().length === 0) {
      res.status(400).json({ error: 'content is required' });
      return;
    }
    if (
      body.latitude !== undefined &&
      body.latitude !== null &&
      (typeof body.latitude !== 'number' || !Number.isFinite(body.latitude))
    ) {
      res.status(400).json({ error: 'latitude must be a finite number' });
      return;
    }
    if (
      body.longitude !== undefined &&
      body.longitude !== null &&
      (typeof body.longitude !== 'number' || !Number.isFinite(body.longitude))
    ) {
      res.status(400).json({ error: 'longitude must be a finite number' });
      return;
    }

    const { participant } = getAuthContext(res);
    const observation = createObservation(deps.db, {
      incidentId: req.params.id,
      authorId: participant.id,
      authorName: participant.display_name,
      content: body.content.trim(),
      latitude: typeof body.latitude === 'number' ? body.latitude : null,
      longitude: typeof body.longitude === 'number' ? body.longitude : null,
    });

    deps.onObservationCreated(observation);
    res.status(201).json({ observation });
  });

  return r;
}
