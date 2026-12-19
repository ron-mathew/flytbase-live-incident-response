const API_URL = process.env.E2E_API_URL ?? 'http://localhost:4000';

export interface CreatedIncident {
  incident: { id: string; name: string; status: 'active' | 'closed'; invite_token: string };
  participant: { id: string; display_name: string; role: string };
  sessionToken: string;
  inviteToken: string;
}

export async function apiCreateIncident(
  name: string,
  displayName = 'Commander'
): Promise<CreatedIncident> {
  const res = await fetch(`${API_URL}/api/incidents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, displayName }),
  });
  if (!res.ok) throw new Error(`create incident failed: ${res.status}`);
  return (await res.json()) as CreatedIncident;
}

export async function apiJoinIncident(
  incidentId: string,
  inviteToken: string,
  displayName: string,
  role: 'commander' | 'responder' | 'observer' = 'responder'
): Promise<{ participant: { id: string }; sessionToken: string }> {
  const res = await fetch(`${API_URL}/api/incidents/${incidentId}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ inviteToken, displayName, role }),
  });
  if (!res.ok) throw new Error(`join incident failed: ${res.status}`);
  return (await res.json()) as { participant: { id: string }; sessionToken: string };
}

export async function apiAssignDrone(
  incidentId: string,
  sessionToken: string,
  droneId: string
): Promise<Response> {
  return fetch(`${API_URL}/api/incidents/${incidentId}/drones`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Session-Token': sessionToken },
    body: JSON.stringify({ droneId }),
  });
}

export async function apiUnassignDrone(
  incidentId: string,
  sessionToken: string,
  droneId: string
): Promise<Response> {
  return fetch(`${API_URL}/api/incidents/${incidentId}/drones/${encodeURIComponent(droneId)}`, {
    method: 'DELETE',
    headers: { 'X-Session-Token': sessionToken },
  });
}

export async function apiCloseIncident(
  incidentId: string,
  sessionToken: string
): Promise<Response> {
  return fetch(`${API_URL}/api/incidents/${incidentId}/close`, {
    method: 'POST',
    headers: { 'X-Session-Token': sessionToken },
  });
}

export async function apiInjectFault(body: {
  kind: string;
  seconds?: number;
  value?: number;
  deviceId?: string;
}): Promise<void> {
  const res = await fetch(`${API_URL}/api/control/fault`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`inject fault failed: ${res.status}`);
}

export async function apiClearFaults(): Promise<void> {
  await fetch(`${API_URL}/api/control/fault/clear`, { method: 'POST' }).catch(() => undefined);
}

export async function apiGetHistory(incidentId: string, sessionToken: string): Promise<Response> {
  return fetch(`${API_URL}/api/incidents/${incidentId}/history`, {
    headers: { 'X-Session-Token': sessionToken },
  });
}

export { API_URL };
