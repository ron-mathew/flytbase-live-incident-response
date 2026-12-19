import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { appendEvent, getEvents } from '../src/events/service.js';

function makeApp() {
  return createApp({
    simSharedSecret: 'sim-secret',
    simUrl: 'http://127.0.0.1:1',
    corsOrigin: ['http://localhost:4010'],
    orgId: 'flytbase',
    videoApiUrl: 'http://127.0.0.1:1',
    videoRtspInternal: 'rtsp://localhost:8554',
    videoWhepPublicUrl: 'http://localhost:8889',
    videoSampleFiles: ['/samples/sample-1.mp4'],
  });
}

describe('incidents lifecycle & sequencing', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it('creates, lists, joins, leaves, and closes incidents while enforcing auth and CORS', async () => {
    const app = makeApp();
    cleanups.push(() => {
      app.io.close();
      app.httpServer.close();
      app.db.close();
    });

    // CORS preflight allows X-Session-Token
    const preflight = await request(app.app)
      .options('/api/incidents')
      .set('Origin', 'http://localhost:4010')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'X-Session-Token');
    expect(preflight.headers['access-control-allow-headers']).toContain('X-Session-Token');

    // Create incident
    const createRes = await request(app.app)
      .post('/api/incidents')
      .send({ name: 'Wildfire Alpha', description: 'North ridge', displayName: 'Commander' });
    expect(createRes.status).toBe(201);
    const { incident, sessionToken: cmdToken, inviteToken } = createRes.body;
    expect(incident.status).toBe('active');
    expect(incident.creator_id).toBe(createRes.body.participant.id);

    // Public list omits invite_token
    const listRes = await request(app.app).get('/api/incidents');
    expect(listRes.status).toBe(200);
    expect(listRes.body.incidents).toHaveLength(1);
    expect(listRes.body.incidents[0].invite_token).toBeUndefined();

    // Reject bad invite token
    const badJoin = await request(app.app)
      .post(`/api/incidents/${incident.id}/join`)
      .send({ inviteToken: 'wrong-invite', displayName: 'Bob' });
    expect(badJoin.status).toBe(403);

    // Join with valid invite token
    const joinRes = await request(app.app)
      .post(`/api/incidents/${incident.id}/join`)
      .send({ inviteToken, displayName: 'Responder Bob' });
    expect(joinRes.status).toBe(201);
    const bobToken = joinRes.body.sessionToken as string;

    // Non-creator cannot close
    const closeByBob = await request(app.app)
      .post(`/api/incidents/${incident.id}/close`)
      .set('X-Session-Token', bobToken);
    expect(closeByBob.status).toBe(403);

    // Bob leaves explicitly -> token rejected afterward
    const leaveRes = await request(app.app)
      .post(`/api/incidents/${incident.id}/leave`)
      .set('X-Session-Token', bobToken);
    expect(leaveRes.status).toBe(200);

    const bobHistoryAfterLeave = await request(app.app)
      .get(`/api/incidents/${incident.id}/history`)
      .set('X-Session-Token', bobToken);
    expect(bobHistoryAfterLeave.status).toBe(403);

    // Creator closes incident
    const closeRes = await request(app.app)
      .post(`/api/incidents/${incident.id}/close`)
      .set('X-Session-Token', cmdToken);
    expect(closeRes.status).toBe(200);
    expect(closeRes.body.incident.status).toBe('closed');

    // Closed incident rejects writes & joins, but allows history reads for active participant
    const joinClosed = await request(app.app)
      .post(`/api/incidents/${incident.id}/join`)
      .send({ inviteToken, displayName: 'Late' });
    expect(joinClosed.status).toBe(403);

    const postMsgClosed = await request(app.app)
      .post(`/api/incidents/${incident.id}/messages`)
      .set('X-Session-Token', cmdToken)
      .send({ content: 'after close' });
    expect(postMsgClosed.status).toBe(403);

    const historyRes = await request(app.app)
      .get(`/api/incidents/${incident.id}/history`)
      .set('X-Session-Token', cmdToken);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.events.map((e: { kind: string }) => e.kind)).toEqual([
      'incident_created',
      'participant_joined',
      'participant_left',
      'incident_closed',
    ]);
  });

  it('allocates 50 synchronous event seq values monotonically without gaps', () => {
    const app = makeApp();
    cleanups.push(() => {
      app.io.close();
      app.httpServer.close();
      app.db.close();
    });

    app.db
      .prepare(
        `INSERT INTO incidents (id, name, description, status, created_at, invite_token, creator_id)
         VALUES ('inc-seq', 'Seq Test', '', 'active', 1000, 'inv-seq', 'p-1')`
      )
      .run();

    const seqs: number[] = [];
    for (let i = 0; i < 50; i++) {
      const ev = appendEvent(app.db, 'inc-seq', 'test_event', null, { i });
      seqs.push(ev.seq);
    }

    expect(seqs).toEqual(Array.from({ length: 50 }, (_, idx) => idx + 1));
    expect(getEvents(app.db, 'inc-seq').map((e) => e.seq)).toEqual(seqs);
  });
});
