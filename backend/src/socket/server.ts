import { timingSafeEqual } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import type Database from 'better-sqlite3';
import { Server, type Namespace, type Socket } from 'socket.io';
import {
  CLIENT_EVENTS,
  INCIDENT_EVENTS,
  SIM_EVENTS,
  isTopicAuthorised,
  parseTopic,
} from '@cockpit/protocol';
import type {
  CockpitAuthMode,
  Command,
  CommandAck,
  Message,
  PublishMessage,
} from '@cockpit/protocol';
import { hashSessionToken, type IncidentRow, type ParticipantRow } from '../auth/middleware.js';
import type { FaultController } from '../control/faults.js';
import { getIncidentSnapshot } from '../incidents/service.js';
import { createMessage } from '../messages/service.js';
import { leaveIncident } from '../participants/service.js';
import type { RetainedStore } from './retained.js';

export interface CockpitAuthConfig {
  mode: CockpitAuthMode;
  token?: string;
}

export interface SocketDeps {
  simSharedSecret: string;
  corsOrigin: string[];
  retained: RetainedStore;
  onCommand: (cmd: Command) => Promise<CommandAck>;
  onSimStatus: (connected: boolean) => void;
  /** Set after construction so the controller can kick sockets through the hub. */
  faults?: () => FaultController | undefined;
  /** Optional SQLite DB; enables the authenticated /incident namespace when provided. */
  db?: Database.Database;
  /** Explicit access policy for the default `/` cockpit namespace. */
  cockpitAuth?: CockpitAuthConfig;
  /** Optional drone-assignment lookup; falls back to querying `incident_drones`. */
  listAssignedDrones?: (incidentId: string) => string[];
}

export interface SocketHub {
  io: Server;
  publish: (msg: PublishMessage) => void;
  kickClients: () => void;
  kickSimulator: () => void;
  notifyDroneAssigned: (incidentId: string, droneId: string) => void;
  notifyDroneUnassigned: (incidentId: string, droneId: string) => void;
  closeIncidentRoom: (incidentId: string) => void;
  disconnectParticipantFromIncident: (incidentId: string, participantId: string) => void;
  emitToIncident: (incidentId: string, event: string, payload: unknown) => void;
  emitMessage: (message: Message) => void;
}

function constantTimeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function revokeTelemetryRooms(socket: Socket, deviceId?: string): void {
  for (const room of socket.rooms) {
    if (room === socket.id) continue;
    const parsed = parseTopic(room);
    if (parsed !== null && (deviceId === undefined || parsed.deviceId === deviceId)) {
      socket.leave(room);
    }
  }
}

export function attachSocket(httpServer: HttpServer, deps: SocketDeps): SocketHub {
  const origin = deps.corsOrigin.includes('*') ? '*' : deps.corsOrigin;
  const io = new Server(httpServer, { cors: { origin } });

  const faults = () => deps.faults?.();
  const incidentNs: Namespace = io.of('/incident');
  const droneCache = new Map<string, Set<string>>();
  const participantSockets = new Map<string, Set<string>>();

  const loadAssignedDrones = (incidentId: string): string[] => {
    if (deps.listAssignedDrones) return deps.listAssignedDrones(incidentId);
    if (!deps.db) return [];
    const rows = deps.db
      .prepare('SELECT drone_id FROM incident_drones WHERE incident_id = ?')
      .all(incidentId) as Array<{ drone_id: string }>;
    return rows.map((r) => r.drone_id);
  };

  const ensureDroneCache = (incidentId: string): Set<string> => {
    let cached = droneCache.get(incidentId);
    if (!cached) {
      cached = new Set(loadAssignedDrones(incidentId));
      droneCache.set(incidentId, cached);
    }
    return cached;
  };

  const refreshDroneCache = (incidentId: string): Set<string> => {
    const fresh = new Set(loadAssignedDrones(incidentId));
    droneCache.set(incidentId, fresh);
    return fresh;
  };

  const publish = (msg: PublishMessage) => {
    const f = faults();
    if (f?.shouldDrop(msg.topic)) return;
    if (!msg.topic.endsWith('/alerts')) deps.retained.set(msg.topic, msg.payload);
    const emit = () => {
      io.of('/').to(msg.topic).emit(msg.topic, msg.payload);
      incidentNs.to(msg.topic).emit(msg.topic, msg.payload);
    };
    const delay = f?.delayFor() ?? 0;
    if (delay > 0) setTimeout(emit, delay);
    else emit();
  };

  // Default `/` namespace (legacy cockpit), governed by explicit cockpitAuth policy.
  io.of('/').use((socket, next) => {
    if (faults()?.socketRefused()) return next(new Error('unavailable'));
    const mode = deps.cockpitAuth?.mode ?? 'open';
    if (mode === 'disabled') return next(new Error('unauthorized'));
    if (mode === 'token') {
      const provided = socket.handshake.auth?.['cockpit-token'];
      const expected = deps.cockpitAuth?.token ?? '';
      if (!expected || typeof provided !== 'string' || !constantTimeMatch(provided, expected)) {
        return next(new Error('unauthorized'));
      }
    }
    next();
  });

  io.of('/').on('connection', (socket) => {
    socket.on(CLIENT_EVENTS.SUBSCRIBE, ({ topic }: { topic: string }) => {
      if (typeof topic !== 'string') return;
      socket.join(topic);
      const last = deps.retained.get(topic);
      if (last !== undefined) socket.emit(topic, last);
    });

    socket.on(CLIENT_EVENTS.UNSUBSCRIBE, ({ topic }: { topic: string }) => {
      if (typeof topic === 'string') socket.leave(topic);
    });

    socket.on(CLIENT_EVENTS.COMMAND, async (cmd: Command, ack?: (a: CommandAck) => void) => {
      const reply = (a: CommandAck) => ack?.(a);
      if (!cmd || typeof cmd.deviceId !== 'string' || typeof cmd.type !== 'string') {
        return reply({ ok: false, error: 'invalid command' });
      }
      reply(await deps.onCommand(cmd));
    });
  });

  // Dedicated `/incident` namespace with mandatory handshake authentication.
  if (deps.db) {
    const db = deps.db;

    incidentNs.use((socket, next) => {
      if (faults()?.socketRefused()) return next(new Error('unavailable'));

      const rawToken = socket.handshake.auth?.['session-token'];
      const incidentId = socket.handshake.auth?.['incident-id'];
      if (
        typeof rawToken !== 'string' ||
        rawToken.trim().length === 0 ||
        typeof incidentId !== 'string' ||
        incidentId.trim().length === 0
      ) {
        return next(new Error('unauthorized'));
      }

      const tokenHash = hashSessionToken(rawToken);
      const pRow = db
        .prepare(
          'SELECT * FROM participants WHERE session_token_hash = ? AND incident_id = ? AND left_at IS NULL'
        )
        .get(tokenHash, incidentId) as ParticipantRow | undefined;

      if (!pRow) return next(new Error('unauthorized'));

      const iRow = db.prepare('SELECT * FROM incidents WHERE id = ?').get(incidentId) as
        | IncidentRow
        | undefined;
      if (!iRow) return next(new Error('unauthorized'));
      if (iRow.status !== 'active') return next(new Error('incident_closed'));

      ensureDroneCache(incidentId);
      socket.data.participantId = pRow.id;
      socket.data.incidentId = pRow.incident_id;
      socket.data.displayName = pRow.display_name;
      next();
    });

    incidentNs.on('connection', (socket) => {
      const participantId = socket.data.participantId as string;
      const incidentId = socket.data.incidentId as string;
      const displayName = socket.data.displayName as string;
      const roomName = `incident:${incidentId}`;

      socket.join(roomName);

      let tabs = participantSockets.get(participantId);
      if (!tabs) {
        tabs = new Set();
        participantSockets.set(participantId, tabs);
      }
      const wasOffline = tabs.size === 0;
      tabs.add(socket.id);

      if (wasOffline) {
        db.prepare('UPDATE participants SET connected = 1, last_seen = ? WHERE id = ?').run(
          Date.now(),
          participantId
        );
        incidentNs.to(roomName).emit(INCIDENT_EVENTS.PART_ONLINE, {
          incidentId,
          participantId,
        });
      }

      const snapshot = getIncidentSnapshot(db, incidentId, participantId);
      if (snapshot) {
        socket.emit(INCIDENT_EVENTS.SNAPSHOT, snapshot);
      }

      socket.on(CLIENT_EVENTS.SUBSCRIBE, ({ topic }: { topic: string }) => {
        if (typeof topic !== 'string') return;
        const allowed = ensureDroneCache(incidentId);
        if (!isTopicAuthorised(topic, allowed)) return;
        socket.join(topic);
        const last = deps.retained.get(topic);
        if (last !== undefined) socket.emit(topic, last);
      });

      socket.on(CLIENT_EVENTS.UNSUBSCRIBE, ({ topic }: { topic: string }) => {
        if (typeof topic === 'string') socket.leave(topic);
      });

      socket.on(
        INCIDENT_EVENTS.MESSAGE,
        (
          payload: { content?: unknown; recipientId?: unknown },
          ack?: (res: { ok: boolean; error?: string; message?: Message }) => void
        ) => {
          if (typeof payload?.content !== 'string' || payload.content.trim().length === 0) {
            ack?.({ ok: false, error: 'content is required' });
            return;
          }
          if (
            payload.recipientId !== undefined &&
            payload.recipientId !== null &&
            typeof payload.recipientId !== 'string'
          ) {
            ack?.({ ok: false, error: 'invalid recipientId' });
            return;
          }
          const active = db
            .prepare('SELECT status FROM incidents WHERE id = ?')
            .get(incidentId) as { status: string } | undefined;
          if (!active || active.status !== 'active') {
            ack?.({ ok: false, error: 'incident is closed' });
            return;
          }

          const result = createMessage(db, {
            incidentId,
            senderId: participantId,
            senderName: displayName,
            recipientId: typeof payload.recipientId === 'string' ? payload.recipientId : null,
            content: payload.content.trim(),
          });
          if (!result.ok) {
            ack?.({ ok: false, error: result.error });
            return;
          }
          emitMessage(result.message);
          ack?.({ ok: true, message: result.message });
        }
      );

      socket.on(
        INCIDENT_EVENTS.LOCATION,
        (payload: { latitude?: unknown; longitude?: unknown }) => {
          if (
            typeof payload?.latitude !== 'number' ||
            !Number.isFinite(payload.latitude) ||
            typeof payload?.longitude !== 'number' ||
            !Number.isFinite(payload.longitude)
          ) {
            return;
          }
          incidentNs.to(roomName).emit(INCIDENT_EVENTS.PART_LOCATION, {
            incidentId,
            participantId,
            latitude: payload.latitude,
            longitude: payload.longitude,
            timestamp: Date.now(),
          });
        }
      );

      socket.on(INCIDENT_EVENTS.PRESENCE, () => {
        db.prepare('UPDATE participants SET last_seen = ? WHERE id = ?').run(
          Date.now(),
          participantId
        );
      });

      socket.on(INCIDENT_EVENTS.LEAVE, () => {
        leaveIncident(db, incidentId, participantId);
        disconnectParticipantFromIncident(incidentId, participantId);
      });

      socket.on('disconnect', () => {
        const set = participantSockets.get(participantId);
        if (!set) return;
        set.delete(socket.id);
        if (set.size === 0) {
          participantSockets.delete(participantId);
          db.prepare('UPDATE participants SET connected = 0, last_seen = ? WHERE id = ?').run(
            Date.now(),
            participantId
          );
          incidentNs.to(roomName).emit(INCIDENT_EVENTS.PART_OFFLINE, {
            incidentId,
            participantId,
          });
        }
      });
    });
  }

  const sim = io.of('/sim');
  sim.use((socket, next) => {
    if (socket.handshake.auth?.secret !== deps.simSharedSecret) return next(new Error('unauthorized'));
    if (faults()?.simRefused()) return next(new Error('unavailable'));
    next();
  });
  sim.on('connection', (socket) => {
    deps.onSimStatus(true);
    socket.on(SIM_EVENTS.PUBLISH, (msg: PublishMessage) => {
      if (msg && typeof msg.topic === 'string') publish(msg);
    });
    socket.on('disconnect', () => deps.onSimStatus(sim.sockets.size > 0));
  });

  const emitToIncident = (incidentId: string, event: string, payload: unknown) => {
    incidentNs.to(`incident:${incidentId}`).emit(event, payload);
  };

  const emitMessage = (message: Message) => {
    if (message.recipient_id === null) {
      incidentNs.to(`incident:${message.incident_id}`).emit(INCIDENT_EVENTS.MSG_OUT, message);
      return;
    }
    const targets = new Set<string>();
    for (const sid of participantSockets.get(message.sender_id) ?? []) targets.add(sid);
    for (const sid of participantSockets.get(message.recipient_id) ?? []) targets.add(sid);
    for (const sid of targets) {
      incidentNs.sockets.get(sid)?.emit(INCIDENT_EVENTS.MSG_OUT, message);
    }
  };

  const notifyDroneAssigned = (incidentId: string, droneId: string) => {
    refreshDroneCache(incidentId);
    incidentNs.to(`incident:${incidentId}`).emit(INCIDENT_EVENTS.DRONE_ASSIGNED, {
      incidentId,
      droneId,
    });
  };

  const notifyDroneUnassigned = (incidentId: string, droneId: string) => {
    refreshDroneCache(incidentId);
    const roomName = `incident:${incidentId}`;
    const roomSockets = incidentNs.adapter.rooms.get(roomName);
    if (roomSockets) {
      for (const sid of roomSockets) {
        const s = incidentNs.sockets.get(sid);
        if (s) revokeTelemetryRooms(s, droneId);
      }
    }
    incidentNs.to(roomName).emit(INCIDENT_EVENTS.DRONE_UNASSIGNED, {
      incidentId,
      droneId,
    });
  };

  const closeIncidentRoom = (incidentId: string) => {
    const roomName = `incident:${incidentId}`;
    incidentNs.to(roomName).emit(INCIDENT_EVENTS.CLOSED, { incidentId });
    const roomSockets = incidentNs.adapter.rooms.get(roomName);
    if (roomSockets) {
      for (const sid of [...roomSockets]) {
        const s = incidentNs.sockets.get(sid);
        if (s) {
          revokeTelemetryRooms(s);
          s.leave(roomName);
          s.disconnect(true);
        }
      }
    }
    droneCache.delete(incidentId);
  };

  const disconnectParticipantFromIncident = (incidentId: string, participantId: string) => {
    const roomName = `incident:${incidentId}`;
    const sids = [...(participantSockets.get(participantId) ?? [])];
    for (const sid of sids) {
      const s = incidentNs.sockets.get(sid);
      if (s) {
        revokeTelemetryRooms(s);
        s.leave(roomName);
        s.disconnect(true);
      }
    }
  };

  return {
    io,
    publish,
    kickClients: () => {
      io.of('/').disconnectSockets(true);
      incidentNs.disconnectSockets(true);
    },
    kickSimulator: () => sim.disconnectSockets(true),
    notifyDroneAssigned,
    notifyDroneUnassigned,
    closeIncidentRoom,
    disconnectParticipantFromIncident,
    emitToIncident,
    emitMessage,
  };
}
