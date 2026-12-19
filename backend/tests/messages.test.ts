import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

function makeApp() {
  return createApp({
    simSharedSecret: 'sim-secret',
    simUrl: 'http://127.0.0.1:1',
    corsOrigin: ['*'],
    orgId: 'flytbase',
    videoApiUrl: 'http://127.0.0.1:1',
    videoRtspInternal: 'rtsp://localhost:8554',
    videoWhepPublicUrl: 'http://localhost:8889',
    videoSampleFiles: ['/samples/sample-1.mp4'],
  });
}

describe('messages & observations access control', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
  });

  it('isolates DMs to sender and recipient and stores geo-located observations', async () => {
    const app = makeApp();
    cleanups.push(() => {
      app.io.close();
      app.httpServer.close();
      app.db.close();
    });

    const createRes = await request(app.app)
      .post('/api/incidents')
      .send({ name: 'Search Ops', displayName: 'Alice' });
    const incidentId = createRes.body.incident.id as string;
    const aliceToken = createRes.body.sessionToken as string;
    const inviteToken = createRes.body.inviteToken as string;

    const bobJoin = await request(app.app)
      .post(`/api/incidents/${incidentId}/join`)
      .send({ inviteToken, displayName: 'Bob' });
    const bobId = bobJoin.body.participant.id as string;
    const bobToken = bobJoin.body.sessionToken as string;

    const charlieJoin = await request(app.app)
      .post(`/api/incidents/${incidentId}/join`)
      .send({ inviteToken, displayName: 'Charlie' });
    const charlieToken = charlieJoin.body.sessionToken as string;

    // Group message + DM Alice -> Bob
    await request(app.app)
      .post(`/api/incidents/${incidentId}/messages`)
      .set('X-Session-Token', aliceToken)
      .send({ content: 'All hands check-in' });

    const dmRes = await request(app.app)
      .post(`/api/incidents/${incidentId}/messages`)
      .set('X-Session-Token', aliceToken)
      .send({ content: 'Private to Bob', recipientId: bobId });
    expect(dmRes.status).toBe(201);

    const bobMsgs = await request(app.app)
      .get(`/api/incidents/${incidentId}/messages`)
      .set('X-Session-Token', bobToken);
    expect(bobMsgs.body.messages).toHaveLength(2);

    const charlieMsgs = await request(app.app)
      .get(`/api/incidents/${incidentId}/messages`)
      .set('X-Session-Token', charlieToken);
    expect(charlieMsgs.body.messages).toHaveLength(1);
    expect(charlieMsgs.body.messages[0].content).toBe('All hands check-in');

    // Observation with location
    const obsRes = await request(app.app)
      .post(`/api/incidents/${incidentId}/observations`)
      .set('X-Session-Token', bobToken)
      .send({ content: 'Smoke spotted', latitude: 37.7749, longitude: -122.4194 });
    expect(obsRes.status).toBe(201);
    expect(obsRes.body.observation.author_name).toBe('Bob');

    const obsList = await request(app.app)
      .get(`/api/incidents/${incidentId}/observations`)
      .set('X-Session-Token', charlieToken);
    expect(obsList.body.observations).toHaveLength(1);
    expect(obsList.body.observations[0].latitude).toBeCloseTo(37.7749);
  });
});
