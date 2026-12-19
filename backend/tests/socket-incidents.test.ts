import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { io as ioc, type Socket } from 'socket.io-client';
import {
  CLIENT_EVENTS,
  DEVICES_TOPIC,
  INCIDENT_EVENTS,
  topic,
  type DroneAssignmentService,
  type SyncDatabase,
} from '@cockpit/protocol';
import { createApp } from '../src/app.js';
import type { CockpitAuthConfig } from '../src/socket/server.js';

const SIM_SECRET = 'sim-secret';

const testDroneAssignment: DroneAssignmentService = {
  assignDrone(db: SyncDatabase, incidentId: string, droneId: string, assignedBy: string) {
    db.prepare(
      `INSERT OR IGNORE INTO incident_drones (incident_id, drone_id, assigned_at, assigned_by)
       VALUES (?, ?, ?, ?)`
    ).run(incidentId, droneId, Date.now(), assignedBy);
  },
  unassignDrone(db: SyncDatabase, incidentId: string, droneId: string) {
    db.prepare('DELETE FROM incident_drones WHERE incident_id = ? AND drone_id = ?').run(
      incidentId,
      droneId
    );
  },
  listAssignedDrones(db: SyncDatabase, incidentId: string): string[] {
    const rows = db
      .prepare('SELECT drone_id FROM incident_drones WHERE incident_id = ?')
      .all(incidentId) as Array<{ drone_id: string }>;
    return rows.map((r) => r.drone_id);
  },
};

function connectNs(baseUrl: string, ns: string, auth: Record<string, unknown>): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = ioc(`${baseUrl}${ns}`, { auth, transports: ['websocket'], reconnection: false });
    s.on('connect', () => resolve(s));
    s.on('connect_error', (e) => reject(e));
  });
}

async function startTestServer(cockpitAuth?: CockpitAuthConfig) {
  const app = createApp({
    simSharedSecret: SIM_SECRET,
    simUrl: 'http://127.0.0.1:1',
    corsOrigin: ['*'],
    orgId: 'flytbase',
    videoApiUrl: 'http://127.0.0.1:1',
    videoRtspInternal: 'rtsp://localhost:8554',
    videoWhepPublicUrl: 'http://localhost:8889',
    videoSampleFiles: ['/samples/sample-1.mp4'],
    cockpitAuth,
    droneAssignment: testDroneAssignment,
  });
  await new Promise<void>((r) => app.httpServer.listen(0, r));
  const addr = app.httpServer.address();
  const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  return { app, baseUrl };
}

describe('socket /incident security, cockpit auth policy, and unassignment revocation', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
  });

  it('enforces /incident handshake auth and blocks / bypass when cockpitAuth is token or disabled', async () => {
    const { app, baseUrl } = await startTestServer({
      mode: 'token',
      token: 'cockpit-operator-secret',
    });
    cleanups.push(() => {
      app.io.close();
      app.httpServer.close();
      app.db.close();
    });

    const createRes = await request(app.app)
      .post('/api/incidents')
      .send({ name: 'Sec Test', displayName: 'Cmdr' });
    const incidentId = createRes.body.incident.id as string;
    const sessionToken = createRes.body.sessionToken as string;

    // 1. Default `/` rejects unauthenticated and rejects incident session tokens
    await expect(connectNs(baseUrl, '/', {})).rejects.toThrow('unauthorized');
    await expect(
      connectNs(baseUrl, '/', { 'cockpit-token': sessionToken })
    ).rejects.toThrow('unauthorized');

    // Valid cockpit token succeeds on `/`
    const cockpitSock = await connectNs(baseUrl, '/', {
      'cockpit-token': 'cockpit-operator-secret',
    });
    cockpitSock.close();

    // 2. `/incident` rejects missing, invalid, or mismatched credentials
    await expect(connectNs(baseUrl, '/incident', {})).rejects.toThrow('unauthorized');
    await expect(
      connectNs(baseUrl, '/incident', { 'session-token': 'bad', 'incident-id': incidentId })
    ).rejects.toThrow('unauthorized');
    await expect(
      connectNs(baseUrl, '/incident', { 'session-token': sessionToken, 'incident-id': 'other-id' })
    ).rejects.toThrow('unauthorized');

    // Valid `/incident` handshake succeeds and receives snapshot
    const incSock = await connectNs(baseUrl, '/incident', {
      'session-token': sessionToken,
      'incident-id': incidentId,
    });
    incSock.close();
  });

  it('rejects all / connections when cockpitAuth.mode is disabled while /incident works', async () => {
    const { app, baseUrl } = await startTestServer({ mode: 'disabled' });
    cleanups.push(() => {
      app.io.close();
      app.httpServer.close();
      app.db.close();
    });

    const createRes = await request(app.app)
      .post('/api/incidents')
      .send({ name: 'Isolated', displayName: 'Cmdr' });
    const incidentId = createRes.body.incident.id as string;
    const sessionToken = createRes.body.sessionToken as string;

    await expect(connectNs(baseUrl, '/', { 'org-id': 'flytbase' })).rejects.toThrow('unauthorized');

    const incSock = await connectNs(baseUrl, '/incident', {
      'session-token': sessionToken,
      'incident-id': incidentId,
    });
    incSock.close();
  });

  it('prevents unauthorised retained replay and revokes existing multi-tab subscriptions on unassignment', async () => {
    const { app, baseUrl } = await startTestServer({ mode: 'disabled' });
    cleanups.push(() => {
      app.io.close();
      app.httpServer.close();
      app.db.close();
    });

    const sim = await connectNs(baseUrl, '/sim', { secret: SIM_SECRET });
    cleanups.push(() => sim.close());

    const createRes = await request(app.app)
      .post('/api/incidents')
      .send({ name: 'Drone Ops', displayName: 'Cmdr' });
    const incidentId = createRes.body.incident.id as string;
    const cmdToken = createRes.body.sessionToken as string;

    // Assign drone-1; leave drone-2 unassigned
    const assignRes = await request(app.app)
      .post(`/api/incidents/${incidentId}/drones`)
      .set('X-Session-Token', cmdToken)
      .send({ droneId: 'drone-1' });
    expect(assignRes.status).toBe(201);

    const t1 = topic('flytbase', 'drone-1', 'battery');
    const t2 = topic('flytbase', 'drone-2', 'battery');

    // Populate retained store for both drones
    sim.emit('publish', { topic: t1, payload: { percent: 90 } });
    sim.emit('publish', { topic: t2, payload: { percent: 50 } });
    await new Promise((r) => setTimeout(r, 40));

    // Open two tabs (two sockets) for the same participant
    const tab1 = await connectNs(baseUrl, '/incident', {
      'session-token': cmdToken,
      'incident-id': incidentId,
    });
    const tab2 = await connectNs(baseUrl, '/incident', {
      'session-token': cmdToken,
      'incident-id': incidentId,
    });
    cleanups.push(() => {
      tab1.close();
      tab2.close();
    });

    // Subscribe to assigned drone-1 (should replay retained) and unassigned drone-2 (must NOT replay)
    const tab1Events: unknown[] = [];
    const tab2Events: unknown[] = [];
    const tab1Unauth: unknown[] = [];
    tab1.on(t1, (p) => tab1Events.push(p));
    tab2.on(t1, (p) => tab2Events.push(p));
    tab1.on(t2, (p) => tab1Unauth.push(p));

    tab1.emit(CLIENT_EVENTS.SUBSCRIBE, { topic: DEVICES_TOPIC });
    tab1.emit(CLIENT_EVENTS.SUBSCRIBE, { topic: t1 });
    tab2.emit(CLIENT_EVENTS.SUBSCRIBE, { topic: t1 });
    tab1.emit(CLIENT_EVENTS.SUBSCRIBE, { topic: t2 });
    tab1.emit(CLIENT_EVENTS.SUBSCRIBE, { topic: 'malformed/topic' });
    await new Promise((r) => setTimeout(r, 50));

    expect(tab1Events).toEqual([{ percent: 90 }]);
    expect(tab2Events).toEqual([{ percent: 90 }]);
    expect(tab1Unauth).toEqual([]);

    // Unassign drone-1 while tabs remain connected without emitting Unsubscribe
    const unassignedPromise = new Promise<unknown>((r) =>
      tab1.once(INCIDENT_EVENTS.DRONE_UNASSIGNED, r)
    );
    const unassignRes = await request(app.app)
      .delete(`/api/incidents/${incidentId}/drones/drone-1`)
      .set('X-Session-Token', cmdToken);
    expect(unassignRes.status).toBe(200);
    expect(await unassignedPromise).toEqual({ incidentId, droneId: 'drone-1' });

    // Publish new telemetry for drone-1: neither tab1 nor tab2 may receive it
    sim.emit('publish', { topic: t1, payload: { percent: 85 } });
    await new Promise((r) => setTimeout(r, 50));
    expect(tab1Events).toEqual([{ percent: 90 }]);
    expect(tab2Events).toEqual([{ percent: 90 }]);

    // Re-subscribe attempt on existing tab must NOT replay retained telemetry
    tab1.emit(CLIENT_EVENTS.SUBSCRIBE, { topic: t1 });
    await new Promise((r) => setTimeout(r, 40));
    expect(tab1Events).toEqual([{ percent: 90 }]);

    // Reconnect on a new socket and try to subscribe to drone-1 -> must NOT replay retained
    const tab3 = await connectNs(baseUrl, '/incident', {
      'session-token': cmdToken,
      'incident-id': incidentId,
    });
    cleanups.push(() => tab3.close());
    const tab3Events: unknown[] = [];
    tab3.on(t1, (p) => tab3Events.push(p));
    tab3.emit(CLIENT_EVENTS.SUBSCRIBE, { topic: t1 });
    await new Promise((r) => setTimeout(r, 40));
    expect(tab3Events).toEqual([]);
  });
});
