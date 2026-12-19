import { Router } from 'express';
import type Database from 'better-sqlite3';
import type { DroneAssignmentService } from '@cockpit/protocol';
import {
  getAuthContext,
  requireActiveIncident,
  requireCreator,
  requireParticipant,
  requireRole,
} from '../auth/middleware.js';
import {
  closeIncident,
  createIncident,
  getIncidentSnapshot,
  listIncidents,
} from './service.js';
import { DroneAlreadyAssignedError } from './drone-assignment.js';

export interface IncidentRouterDeps {
  db: Database.Database;
  droneAssignment?: DroneAssignmentService;
  onDroneAssigned: (incidentId: string, droneId: string) => void;
  onDroneUnassigned: (incidentId: string, droneId: string) => void;
  onIncidentClosed: (incidentId: string) => void;
}

export function incidentsRouter(deps: IncidentRouterDeps): Router {
  const r = Router();
  const auth = requireParticipant(deps.db);

  r.post('/', (req, res) => {
    const body = req.body as Record<string, unknown>;
    if (
      typeof body?.name !== 'string' ||
      body.name.trim().length === 0 ||
      typeof body?.displayName !== 'string' ||
      body.displayName.trim().length === 0
    ) {
      res.status(400).json({ error: 'name and displayName are required' });
      return;
    }
    if (body.description !== undefined && typeof body.description !== 'string') {
      res.status(400).json({ error: 'description must be a string' });
      return;
    }

    const result = createIncident(deps.db, {
      name: body.name.trim(),
      description: typeof body.description === 'string' ? body.description.trim() : '',
      displayName: body.displayName.trim(),
    });
    res.status(201).json(result);
  });

  r.get('/', (_req, res) => {
    res.json({ incidents: listIncidents(deps.db) });
  });

  r.get('/:id', auth, (req, res) => {
    const { incident } = getAuthContext(res);
    res.json({ incident });
  });

  r.get('/:id/history', auth, (req, res) => {
    const { participant } = getAuthContext(res);
    const afterSeqRaw = req.query.afterSeq;
    const afterSeq =
      typeof afterSeqRaw === 'string' && /^\d+$/.test(afterSeqRaw) ? Number(afterSeqRaw) : 0;

    const snapshot = getIncidentSnapshot(deps.db, req.params.id, participant.id, afterSeq);
    if (!snapshot) {
      res.status(404).json({ error: 'incident not found' });
      return;
    }
    res.json(snapshot);
  });

  r.post('/:id/close', auth, requireActiveIncident, requireCreator, (req, res) => {
    const { participant } = getAuthContext(res);
    const updated = closeIncident(deps.db, req.params.id, participant.id);
    deps.onIncidentClosed(req.params.id);
    res.json({ ok: true, incident: updated });
  });

  r.post(
    '/:id/drones',
    auth,
    requireActiveIncident,
    requireRole(['commander']),
    (req, res) => {
      if (!deps.droneAssignment) {
        res.status(501).json({ error: 'drone assignment service not configured' });
        return;
      }
      const body = req.body as Record<string, unknown>;
      if (typeof body?.droneId !== 'string' || body.droneId.trim().length === 0) {
        res.status(400).json({ error: 'droneId is required' });
        return;
      }
      const droneId = body.droneId.trim();
      const { participant } = getAuthContext(res);
      try {
        deps.droneAssignment.assignDrone(deps.db, req.params.id, droneId, participant.id);
      } catch (err) {
        if (err instanceof DroneAlreadyAssignedError) {
          res.status(409).json({ error: err.message });
          return;
        }
        throw err;
      }
      deps.onDroneAssigned(req.params.id, droneId);
      res.status(201).json({ ok: true, droneId });
    }
  );

  r.delete(
    '/:id/drones/:droneId',
    auth,
    requireActiveIncident,
    requireRole(['commander']),
    (req, res) => {
      if (!deps.droneAssignment) {
        res.status(501).json({ error: 'drone assignment service not configured' });
        return;
      }
      const droneId = req.params.droneId;
      if (!droneId || droneId.trim().length === 0) {
        res.status(400).json({ error: 'droneId is required' });
        return;
      }
      deps.droneAssignment.unassignDrone(deps.db, req.params.id, droneId);
      deps.onDroneUnassigned(req.params.id, droneId);
      res.json({ ok: true });
    }
  );

  return r;
}
