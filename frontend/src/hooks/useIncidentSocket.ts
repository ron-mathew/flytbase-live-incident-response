import { useEffect, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  CLIENT_EVENTS,
  DEVICES_TOPIC,
  DRONE_ATTRIBUTES,
  INCIDENT_EVENTS,
  parseTopic,
  topic,
  type DeviceInfo,
  type DroneAssignmentPayload,
  type GlobalPositionPayload,
  type HeartbeatPayload,
  type IncidentSnapshot,
  type IncidentSocketAuth,
  type Message,
  type Observation,
} from '@cockpit/protocol';
import { config } from '../config';
import { useFreshnessStore } from '../store/freshness.store';
import { useIncidentStore } from '../store/incident.store';
import { useTelemetryStore } from '../store/telemetry.store';

const SERVER_KICK_RETRY_MS = 1000;
const REJECTED_RETRY_MS = 2000;
const PRESENCE_INTERVAL_MS = 15000;

function extractSourceTimestamp(attribute: string, payload: unknown): number | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  if (attribute === 'global_position') {
    const ts = (payload as GlobalPositionPayload).timestamp;
    return typeof ts === 'number' ? ts : undefined;
  }
  if (attribute === 'heartbeat') {
    const ts = (payload as HeartbeatPayload).device_heartbeat_timestamp;
    return typeof ts === 'number' ? ts : undefined;
  }
  return undefined;
}

export interface IncidentSocketHandle {
  sendMessage: (
    content: string,
    recipientId?: string | null
  ) => Promise<{ ok: boolean; error?: string; message?: Message }>;
  sendLocation: (latitude: number, longitude: number) => void;
  leaveIncident: () => void;
}

export function useIncidentSocket(
  incidentId: string | undefined,
  sessionToken: string | null
): IncidentSocketHandle {
  const socketRef = useRef<Socket | null>(null);
  const subscribedDronesRef = useRef<Set<string>>(new Set());
  const allDevicesRef = useRef<DeviceInfo[]>([]);

  useEffect(() => {
    if (!incidentId || !sessionToken) return;

    const incidentStore = useIncidentStore.getState();
    const telemetryStore = useTelemetryStore.getState();
    const freshnessStore = useFreshnessStore.getState();

    incidentStore.setSocketStatus('connecting');
    const auth: IncidentSocketAuth = {
      'session-token': sessionToken,
      'incident-id': incidentId,
      'org-id': config.orgId,
    };

    const socket = io(`${config.apiUrl}/incident`, {
      auth,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });
    socketRef.current = socket;

    const syncTelemetryDevices = (assignedIds: string[]) => {
      const assignedSet = new Set(assignedIds);
      const filtered = allDevicesRef.current.filter(
        (d) => d.type === 'drone' && assignedSet.has(d.id)
      );
      useTelemetryStore.getState().setDevices(filtered);
    };

    const subscribeDrone = (droneId: string) => {
      if (subscribedDronesRef.current.has(droneId)) return;
      subscribedDronesRef.current.add(droneId);
      for (const attr of DRONE_ATTRIBUTES) {
        socket.emit(CLIENT_EVENTS.SUBSCRIBE, { topic: topic(config.orgId, droneId, attr) });
      }
    };

    const unsubscribeDrone = (droneId: string) => {
      if (!subscribedDronesRef.current.has(droneId)) return;
      subscribedDronesRef.current.delete(droneId);
      for (const attr of DRONE_ATTRIBUTES) {
        socket.emit(CLIENT_EVENTS.UNSUBSCRIBE, { topic: topic(config.orgId, droneId, attr) });
      }
      freshnessStore.removeDevice(droneId);
    };

    const reconcileSubscriptions = (assignedIds: string[]) => {
      const target = new Set(assignedIds);
      for (const current of [...subscribedDronesRef.current]) {
        if (!target.has(current)) unsubscribeDrone(current);
      }
      for (const id of target) subscribeDrone(id);
      syncTelemetryDevices(assignedIds);
    };

    let closed = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    socket.on('connect', () => {
      useIncidentStore.getState().setSocketStatus('connected');
      socket.emit(CLIENT_EVENTS.SUBSCRIBE, { topic: DEVICES_TOPIC });
      // Resubscribe assigned drones on reconnect; server enforces authorization.
      for (const droneId of useIncidentStore.getState().assignedDroneIds) {
        for (const attr of DRONE_ATTRIBUTES) {
          socket.emit(CLIENT_EVENTS.SUBSCRIBE, { topic: topic(config.orgId, droneId, attr) });
        }
      }
    });

    socket.on('connect_error', (err: Error) => {
      if (err.message === 'incident_closed') {
        useIncidentStore.getState().setIncidentStatus('closed');
        useIncidentStore.getState().setSocketStatus('disconnected');
        closed = true;
        return;
      }
      useIncidentStore.getState().setSocketStatus('reconnecting');
      useIncidentStore.getState().setError(err.message);
      if (!socket.active && !closed && !retryTimer) {
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (socketRef.current === socket && !socket.connected && !closed) socket.connect();
        }, REJECTED_RETRY_MS);
      }
    });

    socket.on('disconnect', (reason: string) => {
      if (reason === 'io client disconnect' || closed) {
        useIncidentStore.getState().setSocketStatus('disconnected');
        return;
      }
      useIncidentStore.getState().setSocketStatus('reconnecting');
      if (reason === 'io server disconnect' && !retryTimer) {
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (socketRef.current === socket && !closed) socket.connect();
        }, SERVER_KICK_RETRY_MS);
      }
    });

    socket.on(INCIDENT_EVENTS.SNAPSHOT, (snapshot: IncidentSnapshot) => {
      useIncidentStore.getState().applySnapshot(snapshot);
      reconcileSubscriptions(snapshot.assignedDroneIds);
    });

    socket.on(INCIDENT_EVENTS.MSG_OUT, (msg: Message) => {
      useIncidentStore.getState().addMessage(msg);
    });

    socket.on(INCIDENT_EVENTS.PART_ONLINE, (p: { participantId: string }) => {
      useIncidentStore.getState().upsertParticipantOnline(p.participantId);
    });

    socket.on(INCIDENT_EVENTS.PART_OFFLINE, (p: { participantId: string }) => {
      useIncidentStore.getState().setParticipantOffline(p.participantId);
    });

    socket.on(
      INCIDENT_EVENTS.PART_LOCATION,
      (loc: { participantId: string; latitude: number; longitude: number; timestamp: number }) => {
        useIncidentStore.getState().setParticipantLocation(loc);
      }
    );

    socket.on(INCIDENT_EVENTS.DRONE_ASSIGNED, (payload: DroneAssignmentPayload) => {
      useIncidentStore.getState().addAssignedDrone(payload.droneId);
      subscribeDrone(payload.droneId);
      syncTelemetryDevices(useIncidentStore.getState().assignedDroneIds);
    });

    socket.on(INCIDENT_EVENTS.DRONE_UNASSIGNED, (payload: DroneAssignmentPayload) => {
      useIncidentStore.getState().removeAssignedDrone(payload.droneId);
      unsubscribeDrone(payload.droneId);
      syncTelemetryDevices(useIncidentStore.getState().assignedDroneIds);
    });

    socket.on(
      INCIDENT_EVENTS.EVENT,
      (payload: { kind?: string; observation?: Observation }) => {
        if (payload?.kind === 'observation_created' && payload.observation) {
          useIncidentStore.getState().addObservation(payload.observation);
        }
      }
    );

    socket.on(INCIDENT_EVENTS.CLOSED, () => {
      closed = true;
      useIncidentStore.getState().setIncidentStatus('closed');
      useIncidentStore.getState().setSocketStatus('disconnected');
      for (const droneId of [...subscribedDronesRef.current]) unsubscribeDrone(droneId);
      syncTelemetryDevices([]);
    });

    socket.on(DEVICES_TOPIC, (payload: unknown) => {
      if (Array.isArray(payload)) {
        allDevicesRef.current = payload as DeviceInfo[];
        syncTelemetryDevices(useIncidentStore.getState().assignedDroneIds);
      }
    });

    socket.onAny((eventName: string, payload: unknown) => {
      const parsed = parseTopic(eventName);
      if (!parsed) return;
      if (!useIncidentStore.getState().assignedDroneIds.includes(parsed.deviceId)) return;
      useFreshnessStore
        .getState()
        .record(
          parsed.deviceId,
          parsed.attribute,
          Date.now(),
          extractSourceTimestamp(parsed.attribute, payload)
        );
      telemetryStore.applyPayload(parsed.deviceId, parsed.attribute, payload);
    });

    const presenceTimer = window.setInterval(() => {
      if (socket.connected && !closed) {
        socket.emit(INCIDENT_EVENTS.PRESENCE, { incidentId });
      }
    }, PRESENCE_INTERVAL_MS);

    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      window.clearInterval(presenceTimer);
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
      subscribedDronesRef.current.clear();
      useIncidentStore.getState().setSocketStatus('disconnected');
    };
  }, [incidentId, sessionToken]);

  return {
    sendMessage: (content, recipientId = null) =>
      new Promise((resolve) => {
        const s = socketRef.current;
        if (!s || !s.connected) {
          resolve({ ok: false, error: 'socket disconnected' });
          return;
        }
        s.emit(
          INCIDENT_EVENTS.MESSAGE,
          { content, recipientId },
          (ack: { ok: boolean; error?: string; message?: Message }) => resolve(ack)
        );
      }),
    sendLocation: (latitude, longitude) => {
      socketRef.current?.emit(INCIDENT_EVENTS.LOCATION, { latitude, longitude });
    },
    leaveIncident: () => {
      socketRef.current?.emit(INCIDENT_EVENTS.LEAVE, {});
    },
  };
}
