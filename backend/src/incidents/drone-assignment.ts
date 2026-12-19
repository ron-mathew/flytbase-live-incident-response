import type Database from 'better-sqlite3';
import type { DroneAssignmentService, SyncDatabase } from '@cockpit/protocol';
import { appendEvent } from '../events/service.js';

export class DroneAlreadyAssignedError extends Error {
  readonly status = 409;
  constructor(incidentId: string, droneId: string) {
    super(`Drone '${droneId}' is already assigned to incident '${incidentId}'`);
    this.name = 'DroneAlreadyAssignedError';
  }
}

interface RunResult {
  changes?: number;
}

function runInTransaction(db: SyncDatabase, fn: () => void): void {
  const maybeSqlite = db as Partial<Database.Database>;
  if (typeof maybeSqlite.transaction === 'function') {
    maybeSqlite.transaction(fn)();
    return;
  }
  fn();
}

export const droneAssignmentService: DroneAssignmentService = {
  assignDrone(db: SyncDatabase, incidentId: string, droneId: string, assignedBy: string): void {
    const trimmedDroneId = droneId.trim();
    if (trimmedDroneId.length === 0) {
      throw new Error('droneId must be a non-empty string');
    }

    runInTransaction(db, () => {
      const result = db
        .prepare(
          `INSERT OR IGNORE INTO incident_drones (incident_id, drone_id, assigned_at, assigned_by)
           VALUES (?, ?, ?, ?)`
        )
        .run(incidentId, trimmedDroneId, Date.now(), assignedBy) as RunResult | undefined;

      if ((result?.changes ?? 0) === 0) {
        throw new DroneAlreadyAssignedError(incidentId, trimmedDroneId);
      }

      appendEvent(db as Database.Database, incidentId, 'drone_assigned', assignedBy, {
        droneId: trimmedDroneId,
      });
    });
  },

  unassignDrone(db: SyncDatabase, incidentId: string, droneId: string): void {
    const trimmedDroneId = droneId.trim();
    if (trimmedDroneId.length === 0) {
      throw new Error('droneId must be a non-empty string');
    }

    runInTransaction(db, () => {
      const result = db
        .prepare('DELETE FROM incident_drones WHERE incident_id = ? AND drone_id = ?')
        .run(incidentId, trimmedDroneId) as RunResult | undefined;

      if ((result?.changes ?? 0) > 0) {
        appendEvent(db as Database.Database, incidentId, 'drone_unassigned', null, {
          droneId: trimmedDroneId,
        });
      }
    });
  },

  listAssignedDrones(db: SyncDatabase, incidentId: string): string[] {
    const rows = db
      .prepare('SELECT drone_id FROM incident_drones WHERE incident_id = ? ORDER BY assigned_at ASC')
      .all(incidentId) as Array<{ drone_id: string }>;
    return rows.map((r) => r.drone_id);
  },
};
