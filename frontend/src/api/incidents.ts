import type {
  Incident,
  IncidentSnapshot,
  Message,
  Observation,
  Participant,
  ParticipantRole,
} from '@cockpit/protocol';
import { config } from '../config';

export interface IncidentSummary {
  id: string;
  name: string;
  description: string;
  status: Incident['status'];
  created_at: number;
  closed_at: number | null;
  creator_id: string;
}

export interface CreateIncidentResponse {
  incident: Incident;
  participant: Participant;
  sessionToken: string;
  inviteToken: string;
}

export interface JoinIncidentResponse {
  participant: Participant;
  sessionToken: string;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
  sessionToken?: string | null;
}

async function incidentFetch<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.sessionToken) headers['X-Session-Token'] = opts.sessionToken;

  const res = await fetch(`${config.apiUrl}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });

  let json: (T & { error?: string }) | undefined;
  try {
    json = (await res.json()) as T & { error?: string };
  } catch {
    json = undefined;
  }

  if (!res.ok) {
    throw new Error(json?.error ?? `request failed (${res.status})`);
  }
  return json as T;
}

export function getStoredSessionToken(incidentId: string): string | null {
  try {
    return window.localStorage.getItem(`session-token-${incidentId}`);
  } catch {
    return null;
  }
}

export function storeSessionToken(incidentId: string, token: string): void {
  try {
    window.localStorage.setItem(`session-token-${incidentId}`, token);
  } catch {
    // ignore storage errors in restricted contexts
  }
}

export function clearSessionToken(incidentId: string): void {
  try {
    window.localStorage.removeItem(`session-token-${incidentId}`);
  } catch {
    // ignore
  }
}

export const incidentsApi = {
  list: () => incidentFetch<{ incidents: IncidentSummary[] }>('/api/incidents'),

  create: (input: { name: string; description?: string; displayName: string }) =>
    incidentFetch<CreateIncidentResponse>('/api/incidents', {
      method: 'POST',
      body: input,
    }),

  get: (incidentId: string, sessionToken: string) =>
    incidentFetch<{ incident: Incident }>(`/api/incidents/${incidentId}`, { sessionToken }),

  history: (incidentId: string, sessionToken: string, afterSeq = 0) =>
    incidentFetch<IncidentSnapshot>(
      `/api/incidents/${incidentId}/history${afterSeq > 0 ? `?afterSeq=${afterSeq}` : ''}`,
      { sessionToken }
    ),

  join: (
    incidentId: string,
    input: { inviteToken: string; displayName: string; role?: ParticipantRole }
  ) =>
    incidentFetch<JoinIncidentResponse>(`/api/incidents/${incidentId}/join`, {
      method: 'POST',
      body: input,
    }),

  rejoin: (incidentId: string, sessionToken: string) =>
    incidentFetch<{
      participantId: string;
      role: ParticipantRole;
      incidentStatus: Incident['status'];
      participant: Participant;
    }>(`/api/incidents/${incidentId}/rejoin`, {
      method: 'POST',
      sessionToken,
    }),

  leave: (incidentId: string, sessionToken: string) =>
    incidentFetch<{ ok: boolean }>(`/api/incidents/${incidentId}/leave`, {
      method: 'POST',
      sessionToken,
    }),

  close: (incidentId: string, sessionToken: string) =>
    incidentFetch<{ ok: boolean; incident: Incident }>(`/api/incidents/${incidentId}/close`, {
      method: 'POST',
      sessionToken,
    }),

  listParticipants: (incidentId: string, sessionToken: string) =>
    incidentFetch<{ participants: Participant[] }>(`/api/incidents/${incidentId}/participants`, {
      sessionToken,
    }),

  listMessages: (incidentId: string, sessionToken: string) =>
    incidentFetch<{ messages: Message[] }>(`/api/incidents/${incidentId}/messages`, {
      sessionToken,
    }),

  sendMessage: (
    incidentId: string,
    sessionToken: string,
    input: { content: string; recipientId?: string | null }
  ) =>
    incidentFetch<{ message: Message }>(`/api/incidents/${incidentId}/messages`, {
      method: 'POST',
      sessionToken,
      body: input,
    }),

  listObservations: (incidentId: string, sessionToken: string) =>
    incidentFetch<{ observations: Observation[] }>(`/api/incidents/${incidentId}/observations`, {
      sessionToken,
    }),

  createObservation: (
    incidentId: string,
    sessionToken: string,
    input: { content: string; latitude?: number | null; longitude?: number | null }
  ) =>
    incidentFetch<{ observation: Observation }>(`/api/incidents/${incidentId}/observations`, {
      method: 'POST',
      sessionToken,
      body: input,
    }),

  assignDrone: (incidentId: string, sessionToken: string, droneId: string) =>
    incidentFetch<{ ok: boolean; droneId: string }>(`/api/incidents/${incidentId}/drones`, {
      method: 'POST',
      sessionToken,
      body: { droneId },
    }),

  unassignDrone: (incidentId: string, sessionToken: string, droneId: string) =>
    incidentFetch<{ ok: boolean }>(
      `/api/incidents/${incidentId}/drones/${encodeURIComponent(droneId)}`,
      { method: 'DELETE', sessionToken }
    ),
};
