import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { io as ioc, type Socket } from 'socket.io-client';
import { CLIENT_EVENTS, INCIDENT_EVENTS, topic } from '@cockpit/protocol';
import { createApp } from '../src/app.js';
import { createDbClient } from '../src/db/client.js';
import { getEvents } from '../src/events/service.js';
import { createIncident } from '../src/incidents/service.js';
import {
  DroneAlreadyAssignedError,
  droneAssignmentService,
} from '../src/incidents/drone-assignment.js';

const SIM_SECRET = 'sim-secret';

function connectNs(baseUrl: string, ns: string, auth: Record<string, unknown>): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = ioc(`${baseUrl}${ns}`, { auth, transports: ['websocket'], reconnection: false });
    s.on('connect', () => resolve(s));
    s.on('connect_error', (e) => reject(e));
  });
}

async function startApp(db = createDbClient(':memory:')) {
  const app = createApp({
    simSharedSecret: SIM_SECRET,
    simUrl: 'http://127.0.0.1:1',
    corsOrigin: ['*'],
    orgId: 'flytbase',
    videoApiUrl: 'http://127.0.0.1:1',
    videoRtspInternal: 'rtsp://localhost:8554',
    videoWhepPublicUrl: 'http://localhost:8889',
    videoSampleFiles: ['/samples/sample-1.mp4'],
    db,
    cockpitAuth: { mode: 'disabled' },
  });
  await new Promise<void>((r) => app.httpServer.listen(0, r));
  const addr = app.httpServer.address();
  const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  return { app, db, baseUrl };
}

describe('drone-assignment service & integration', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
  });

  it('persists assignments, rejects duplicates, skips spurious unassign events, and appends event history', () => {
    const db = createDbClient(':memory:');
    cleanups.push(() => db.close());

    const { incident, participant } = createIncident(db.sqlite, {
      name: 'Unit Test',
      displayName: 'Cmdr',
    });

    droneAssignmentService.assignDrone(db.sqlite, incident.id, 'drone-1', participant.id);
    expect(droneAssignmentService.listAssignedDrones(db.sqlite, incident.id)).toEqual(['drone-1']);

    // Duplicate assignment throws and does not append a duplicate event
    expect(() =>
      droneAssignmentService.assignDrone(db.sqlite, incident.id, 'drone-1', participant.id)
    ).toThrow(DroneAlreadyAssignedError);

    // Unassigning a non-assigned drone is a no-op with no spurious event
    droneAssignmentService.unassignDrone(db.sqlite, incident.id, 'drone-99');

    // Unassign assigned drone
    droneAssignmentService.unassignDrone(db.sqlite, incident.id, 'drone-1');
    expect(droneAssignmentService.listAssignedDrones(db.sqlite, incident.id)).toEqual([]);

    const events = getEvents(db.sqlite, incident.id);
    expect(events.map((e) => e.kind)).toEqual([
      'incident_created',
      'drone_assigned',
      'drone_unassigned',
    ]);
    expect(events[1].payload).toEqual({ droneId: 'drone-1' });
    expect(events[2].payload).toEqual({ droneId: 'drone-1' });
  });

  it('enforces commander role, returns 409 on duplicate, rejects closed incidents, and revokes live telemetry immediately', async () => {
    const { app, db, baseUrl } = await startApp();
    cleanups.push(() => {
      app.io.close();
      app.httpServer.close();
      db.close();
    });

    const sim = await connectNs(baseUrl, '/sim', { secret: SIM_SECRET });
    cleanups.push(() => sim.close());

    const createRes = await request(app.app)
      .post('/api/incidents')
      .send({ name: 'Integration Ops', displayName: 'Cmdr' });
    const incidentId = createRes.body.incident.id as string;
    const cmdToken = createRes.body.sessionToken as string;
    const inviteToken = createRes.body.inviteToken as string;

    const joinRes = await request(app.app)
      .post(`/api/incidents/${incidentId}/join`)
      .send({ inviteToken, displayName: 'Responder' });
    const respToken = joinRes.body.sessionToken as string;

    // Unauthorized responder gets 403
    const respAssign = await request(app.app)
      .post(`/api/incidents/${incidentId}/drones`)
      .set('X-Session-Token', respToken)
      .send({ droneId: 'drone-1' });
    expect(respAssign.status).toBe(403);

    // Commander assigns drone-1 -> 201
    const assignRes = await request(app.app)
      .post(`/api/incidents/${incidentId}/drones`)
      .set('X-Session-Token', cmdToken)
      .send({ droneId: 'drone-1' });
    expect(assignRes.status).toBe(201);

    // Duplicate assignment -> 409
    const dupRes = await request(app.app)
      .post(`/api/incidents/${incidentId}/drones`)
      .set('X-Session-Token', cmdToken)
      .send({ droneId: 'drone-1' });
    expect(dupRes.status).toBe(409);

    // Responder cannot unassign -> 403
    const respUnassign = await request(app.app)
      .delete(`/api/incidents/${incidentId}/drones/drone-1`)
      .set('X-Session-Token', respToken);
    expect(respUnassign.status).toBe(403);

    // Subscribe responder to drone-1 telemetry
    const respSock = await connectNs(baseUrl, '/incident', {
      'session-token': respToken,
      'incident-id': incidentId,
    });
    cleanups.push(() => respSock.close());

    const t1 = topic('flytbase', 'drone-1', 'battery');
    const received: unknown[] = [];
    respSock.on(t1, (p) => received.push(p));
    respSock.emit(CLIENT_EVENTS.SUBSCRIBE, { topic: t1 });
    await new Promise((r) => setTimeout(r, 40));

    sim.emit('publish', { topic: t1, payload: { percent: 80 } });
    await new Promise((r) => setTimeout(r, 40));
    expect(received).toEqual([{ percent: 80 }]);

    // Unassign triggers notifyDroneUnassigned and immediately revokes room
    const unassigned = new Promise<unknown>((r) =>
      respSock.once(INCIDENT_EVENTS.DRONE_UNASSIGNED, r)
    );
    const unassignRes = await request(app.app)
      .delete(`/api/incidents/${incidentId}/drones/drone-1`)
      .set('X-Session-Token', cmdToken);
    expect(unassignRes.status).toBe(200);
    expect(await unassigned).toEqual({ incidentId, droneId: 'drone-1' });

    sim.emit('publish', { topic: t1, payload: { percent: 75 } });
    await new Promise((r) => setTimeout(r, 40));
    expect(received).toEqual([{ percent: 80 }]);

    // Close incident -> further assign/unassign rejected
    await request(app.app)
      .post(`/api/incidents/${incidentId}/close`)
      .set('X-Session-Token', cmdToken);
    const assignClosed = await request(app.app)
      .post(`/api/incidents/${incidentId}/drones`)
      .set('X-Session-Token', cmdToken)
      .send({ droneId: 'drone-2' });
    expect(assignClosed.status).toBe(403);
  });

  it('lazy-loads assigned drones consistently on cold-cache restart', async () => {
    const db = createDbClient(':memory:');
    cleanups.push(() => db.close());

    const { incident, participant, sessionToken } = createIncident(db.sqlite, {
      name: 'Restart Ops',
      displayName: 'Cmdr',
    });
    droneAssignmentService.assignDrone(db.sqlite, incident.id, 'drone-2', participant.id);

    // Boot fresh app instance (empty droneCache) sharing the same DB
    const { app, baseUrl } = await startApp(db);
    cleanups.push(() => {
      app.io.close();
      app.httpServer.close();
    });

    const sim = await connectNs(baseUrl, '/sim', { secret: SIM_SECRET });
    const sock = await connectNs(baseUrl, '/incident', {
      'session-token': sessionToken,
      'incident-id': incident.id,
    });
    cleanups.push(() => {
      sim.close();
      sock.close();
    });

    const t2 = topic('flytbase', 'drone-2', 'battery');
    const received: unknown[] = [];
    sock.on(t2, (p) => received.push(p));
    sock.emit(CLIENT_EVENTS.SUBSCRIBE, { topic: t2 });
    await new Promise((r) => setTimeout(r, 40));

    sim.emit('publish', { topic: t2, payload: { percent: 64 } });
    await new Promise((r) => setTimeout(r, 40));
    expect(received).toEqual([{ percent: 64 }]);
  });
});
