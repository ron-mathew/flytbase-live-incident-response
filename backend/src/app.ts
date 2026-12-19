import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { INCIDENT_EVENTS } from '@cockpit/protocol';
import type { Command, CommandAck, DroneAssignmentService } from '@cockpit/protocol';
import { controlRouter } from './control/router.js';
import { FaultController } from './control/faults.js';
import { SimClient } from './control/sim-client.js';
import { VideoController } from './control/video.js';
import { createDbClient, type DbClient } from './db/client.js';
import { initSeqCounters } from './events/service.js';
import { droneAssignmentService } from './incidents/drone-assignment.js';
import { incidentsRouter } from './incidents/router.js';
import { messagesRouter } from './messages/router.js';
import { observationsRouter } from './observations/router.js';
import { participantsRouter } from './participants/router.js';
import { RetainedStore } from './socket/retained.js';
import { attachSocket, type CockpitAuthConfig } from './socket/server.js';

export interface AppOptions {
  simSharedSecret: string;
  simUrl: string;
  corsOrigin: string[];
  orgId: string;
  videoApiUrl: string;
  videoRtspInternal: string;
  videoWhepPublicUrl: string;
  videoSampleFiles: string[];
  dbPath?: string;
  db?: DbClient;
  cockpitAuth?: CockpitAuthConfig;
  droneAssignment?: DroneAssignmentService;
}

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

export function createApp(opts: AppOptions) {
  const app = express();
  const httpServer = createServer(app);
  const retained = new RetainedStore();
  const sim = new SimClient(opts.simUrl);
  const startedAt = Date.now();
  let simConnected = false;
  let faults: FaultController | undefined;

  const dbClient = opts.db ?? createDbClient(opts.dbPath ?? ':memory:');
  initSeqCounters(dbClient.sqlite);
  const droneAssignment = opts.droneAssignment ?? droneAssignmentService;

  const hub = attachSocket(httpServer, {
    simSharedSecret: opts.simSharedSecret,
    corsOrigin: opts.corsOrigin,
    retained,
    onCommand: async (cmd: Command): Promise<CommandAck> => {
      try {
        return await sim.command(cmd);
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    },
    onSimStatus: (connected) => {
      simConnected = connected;
    },
    faults: () => faults,
    db: dbClient.sqlite,
    cockpitAuth: opts.cockpitAuth,
    listAssignedDrones: (incidentId) => droneAssignment.listAssignedDrones(dbClient.sqlite, incidentId),
  });

  const video = new VideoController({
    apiUrl: opts.videoApiUrl,
    rtspInternal: opts.videoRtspInternal,
    whepPublicUrl: opts.videoWhepPublicUrl,
    sampleFiles: opts.videoSampleFiles,
    orgId: opts.orgId,
    publish: hub.publish,
  });

  faults = new FaultController({
    kickClients: hub.kickClients,
    kickSimulator: hub.kickSimulator,
    video,
    droneIds: async () => (await sim.devices()).filter((d) => d.type === 'drone').map((d) => d.id),
  });

  app.use(
    cors({
      origin: opts.corsOrigin.includes('*') ? '*' : opts.corsOrigin,
      allowedHeaders: ['Content-Type', 'X-Session-Token'],
    })
  );
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.method !== 'GET') console.log(`[backend] ${req.method} ${req.path} from ${req.ip} ua=${(req.get('user-agent') ?? '').slice(0, 40)} ref=${req.get('referer') ?? '-'}`);
    next();
  });

  app.get('/api/health', async (_req, res) => {
    res.json({
      status: 'ok',
      simulator: simConnected ? 'connected' : 'disconnected',
      video: (await video.isUp()) ? 'up' : 'down',
      uptime: Math.round((Date.now() - startedAt) / 1000),
    });
  });

  app.get('/api/devices', async (_req, res) => {
    try {
      const devices = await sim.devices();
      res.json({ devices, orgId: opts.orgId });
    } catch (e) {
      res.status(502).json({ error: (e as Error).message });
    }
  });

  app.use('/api/control', controlRouter(sim, video, faults));
  app.use(
    '/api/incidents',
    incidentsRouter({
      db: dbClient.sqlite,
      droneAssignment,
      onDroneAssigned: hub.notifyDroneAssigned,
      onDroneUnassigned: hub.notifyDroneUnassigned,
      onIncidentClosed: hub.closeIncidentRoom,
    }),
    participantsRouter({
      db: dbClient.sqlite,
      onParticipantLeft: hub.disconnectParticipantFromIncident,
    }),
    messagesRouter({
      db: dbClient.sqlite,
      onMessageCreated: hub.emitMessage,
    }),
    observationsRouter({
      db: dbClient.sqlite,
      onObservationCreated: (observation) =>
        hub.emitToIncident(observation.incident_id, INCIDENT_EVENTS.EVENT, {
          kind: 'observation_created',
          observation,
        }),
    })
  );

  app.get('/dashboard', (_req, res) => res.sendFile(join(publicDir, 'dashboard.html')));
  app.use('/dashboard', express.static(publicDir));
  app.get('/', (_req, res) => res.redirect('/dashboard'));

  return {
    app,
    httpServer,
    io: hub.io,
    publish: hub.publish,
    sim,
    video,
    retained,
    faults,
    db: dbClient.sqlite,
    hub,
  };
}
