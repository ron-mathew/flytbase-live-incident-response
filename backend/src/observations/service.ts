import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { Observation } from '@cockpit/protocol';
import { appendEvent } from '../events/service.js';

export interface CreateObservationInput {
  incidentId: string;
  authorId: string;
  authorName: string;
  content: string;
  latitude?: number | null;
  longitude?: number | null;
}

export function createObservation(
  db: Database.Database,
  input: CreateObservationInput
): Observation {
  const latitude = input.latitude ?? null;
  const longitude = input.longitude ?? null;

  const tx = db.transaction(() => {
    const id = randomUUID();
    const now = Date.now();
    db.prepare(
      `INSERT INTO observations (id, incident_id, author_id, content, latitude, longitude, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id, input.incidentId, input.authorId, input.content, latitude, longitude, now);

    appendEvent(db, input.incidentId, 'observation_created', input.authorId, {
      observationId: id,
      latitude,
      longitude,
    });

    const observation: Observation = {
      id,
      incident_id: input.incidentId,
      author_id: input.authorId,
      author_name: input.authorName,
      content: input.content,
      latitude,
      longitude,
      created_at: now,
    };

    return observation;
  });

  return tx();
}

export function listObservations(db: Database.Database, incidentId: string): Observation[] {
  return db
    .prepare(
      `SELECT o.id, o.incident_id, o.author_id, p.display_name AS author_name,
              o.content, o.latitude, o.longitude, o.created_at
       FROM observations o
       JOIN participants p ON p.id = o.author_id
       WHERE o.incident_id = ?
       ORDER BY o.created_at ASC`
    )
    .all(incidentId) as Observation[];
}
