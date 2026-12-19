export const ORG_ID = 'flytbase';

export type FlightStatus = 'standby' | 'taking_off' | 'in_flight' | 'landing';

export type DroneAttribute =
  | 'heartbeat'
  | 'global_position'
  | 'attitude'
  | 'battery'
  | 'flight_status'
  | 'alerts'
  | 'video';

export type DockAttribute = 'heartbeat' | 'dock';

export type TelemetryAttribute = DroneAttribute | DockAttribute;

export const DRONE_ATTRIBUTES: DroneAttribute[] = [
  'heartbeat',
  'global_position',
  'attitude',
  'battery',
  'flight_status',
  'alerts',
  'video',
];

export const DOCK_ATTRIBUTES: DockAttribute[] = ['heartbeat', 'dock'];

export function topic(orgId: string, deviceId: string, attribute: TelemetryAttribute): string {
  return `${orgId}/${deviceId}/telemetry/${attribute}`;
}

export interface ParsedTopic {
  orgId: string;
  deviceId: string;
  attribute: TelemetryAttribute;
}

export function parseTopic(t: string): ParsedTopic | null {
  const parts = t.split('/');
  if (parts.length !== 4 || parts[2] !== 'telemetry') return null;
  return { orgId: parts[0], deviceId: parts[1], attribute: parts[3] as TelemetryAttribute };
}

export interface HeartbeatPayload {
  connected: boolean;
  system_time: number;
  device_heartbeat_timestamp: number;
}

export interface GlobalPositionPayload {
  position: {
    latitude: number;
    longitude: number;
    height: number;
    elevation: number;
    gps_satellites: number;
  };
  speed: { horizontal: number; vertical: number };
  home_position: { latitude: number; longitude: number; distance: number };
  timestamp: number;
}

export interface AttitudePayload {
  roll: number;
  pitch: number;
  yaw: number;
}

export interface BatteryPayload {
  percent: number;
  voltage: number;
  temperature: number;
  remaining_flight_time: number;
}

export interface FlightStatusPayload {
  flight_status: FlightStatus;
  mode: 'auto' | 'manual';
  in_air: boolean;
  armed: boolean;
}

export interface AlertPayload {
  level: 'info' | 'warning' | 'error';
  code: string;
  message: string;
  timestamp: number;
}

export interface VideoPayload {
  enabled: boolean;
  url: string | null;
}

export type DockStatus = 'closed' | 'opening' | 'open' | 'closing';

export interface DockPayload {
  status: DockStatus;
  dock_location: { latitude: number; longitude: number; altitude: number };
  weather: {
    temperature: number;
    humidity: number;
    rainfall: number;
    wind: { speed: number; direction: number };
  };
}

export type CommandType = 'takeoff' | 'land';

export interface Command {
  deviceId: string;
  type: CommandType;
}

export interface CommandAck {
  ok: boolean;
  error?: string;
}

export interface SimControl {
  action: 'start' | 'stop' | 'reset';
  speed?: number;
}

export interface VideoControl {
  action: 'start' | 'stop';
  deviceId?: string;
}

export interface DeviceInfo {
  id: string;
  type: 'drone' | 'dock';
  name: string;
  dockId?: string;
  droneId?: string;
}

export interface DroneSnapshot {
  id: string;
  status: FlightStatus;
  latitude: number;
  longitude: number;
  height: number;
  heading: number;
  battery: number;
}

export interface SimSnapshot {
  running: boolean;
  speed: number;
  tick: number;
  drones: Record<string, DroneSnapshot>;
}

export const DEVICES_TOPIC = 'devices';

export interface AddDroneRequest {
  name?: string;
  latitude?: number;
  longitude?: number;
}

export interface PublishMessage {
  topic: string;
  payload: unknown;
}

export const CLIENT_EVENTS = {
  SUBSCRIBE: 'Subscribe',
  UNSUBSCRIBE: 'Unsubscribe',
  COMMAND: 'command',
} as const;

export const SIM_EVENTS = {
  PUBLISH: 'publish',
} as const;

export type FaultKind =
  | 'socket-kick'
  | 'socket-refuse'
  | 'socket-delay'
  | 'socket-drop'
  | 'sim-offline'
  | 'video-freeze'
  | 'video-stutter'
  | 'video-degrade'
  | 'video-flicker';

export const FAULT_KINDS: FaultKind[] = [
  'socket-kick',
  'socket-refuse',
  'socket-delay',
  'socket-drop',
  'sim-offline',
  'video-freeze',
  'video-stutter',
  'video-degrade',
  'video-flicker',
];

export interface FaultRequest {
  kind: FaultKind;
  /** Video faults only: one drone, or every drone when omitted. */
  deviceId?: string;
  /** How long the fault stays active. Omitted = until cleared (kick is instantaneous). */
  seconds?: number;
  /** socket-delay: milliseconds; socket-drop: percent 0..100; video-flicker: restart period in seconds. */
  value?: number;
}

export interface ActiveFault {
  kind: FaultKind;
  deviceId?: string;
  /** Epoch ms when it clears itself, or null when it stays until cleared. */
  until: number | null;
  value?: number;
}

// ── Live Incident Response Platform ──────────────────────────────────────────

export const INCIDENT_EVENTS = {
  // Client → Server
  JOIN: 'incident:join',
  LEAVE: 'incident:leave',
  MESSAGE: 'incident:message',
  LOCATION: 'incident:location',
  PRESENCE: 'incident:presence',
  // Server → Client
  SNAPSHOT: 'incident:snapshot',
  MSG_OUT: 'incident:message_out',
  PART_ONLINE: 'incident:participant_online',
  PART_OFFLINE: 'incident:participant_offline',
  PART_LOCATION: 'incident:participant_location',
  DRONE_ASSIGNED: 'incident:drone_assigned',
  DRONE_UNASSIGNED: 'incident:drone_unassigned',
  EVENT: 'incident:event',
  CLOSED: 'incident:closed',
  ERROR: 'incident:error',
} as const;

export type IncidentStatus = 'active' | 'closed';
export type ParticipantRole = 'commander' | 'responder' | 'observer';

export interface Incident {
  id: string;
  name: string;
  description: string;
  status: IncidentStatus;
  created_at: number;
  closed_at: number | null;
  invite_token: string;
  creator_id: string;
}

export interface Participant {
  id: string;
  incident_id: string;
  display_name: string;
  role: ParticipantRole;
  joined_at: number;
  left_at: number | null;
  last_seen: number;
  connected: boolean;
}

export interface Message {
  id: string;
  incident_id: string;
  sender_id: string;
  sender_name: string;
  recipient_id: string | null;
  content: string;
  created_at: number;
}

export interface Observation {
  id: string;
  incident_id: string;
  author_id: string;
  author_name: string;
  content: string;
  latitude: number | null;
  longitude: number | null;
  created_at: number;
}

export interface IncidentEvent {
  id: string;
  incident_id: string;
  seq: number;
  kind: string;
  actor_id: string | null;
  payload: Record<string, unknown>;
  created_at: number;
}

export interface IncidentSnapshot {
  incident: Incident;
  participants: Participant[];
  messages: Message[];
  observations: Observation[];
  events: IncidentEvent[];
  assignedDroneIds: string[];
  lastSeq: number;
}

/** Structural interface satisfied by better-sqlite3 Database without native dependency in protocol. */
export interface SyncDatabase {
  prepare(sql: string): {
    run(...args: unknown[]): unknown;
    all(...args: unknown[]): unknown[];
  };
}

export interface DroneAssignmentService {
  assignDrone(db: SyncDatabase, incidentId: string, droneId: string, assignedBy: string): void;
  unassignDrone(db: SyncDatabase, incidentId: string, droneId: string): void;
  listAssignedDrones(db: SyncDatabase, incidentId: string): string[];
}

export interface DroneAssignmentPayload {
  incidentId: string;
  droneId: string;
}

export type CockpitAuthMode = 'open' | 'token' | 'disabled';

export interface CockpitSocketAuth {
  'org-id'?: string;
  'cockpit-token'?: string;
}

export interface IncidentSocketAuth {
  'session-token': string;
  'incident-id': string;
  'org-id'?: string;
}

/**
 * Fail-closed subscription authorisation check.
 * - `null`: unrestricted cockpit socket (default `/` namespace only)
 * - `Set<string>`: incident socket — only `DEVICES_TOPIC` and telemetry for listed drone IDs pass
 */
export function isTopicAuthorised(topic: string, allowedDroneIds: Set<string> | null): boolean {
  if (allowedDroneIds === null) return true;
  if (topic === DEVICES_TOPIC) return true;
  const parsed = parseTopic(topic);
  if (parsed === null) return false;
  return allowedDroneIds.has(parsed.deviceId);
}

export type FreshnessState = 'live' | 'delayed' | 'stale' | 'disconnected' | 'unavailable';
