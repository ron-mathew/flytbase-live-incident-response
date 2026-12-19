# FlytBase Live Incident Response — API & Socket Contract

This document is the authoritative Phase 0 integration contract for all agents. It incorporates the approved architecture contract and all security review decisions in `.kiro/_extract_addendum.md`.

---

## 1. Socket.IO Namespaces & Authentication Policies

### `/incident` Namespace (Incident Participants)

- **Handshake Authentication (`io.of('/incident').use(...)`):**
  - Client sends `IncidentSocketAuth` in `socket.handshake.auth`:
    ```ts
    {
      'session-token': string; // raw 64-hex token issued at create/join
      'incident-id': string;   // target incident UUID
      'org-id'?: string;
    }
    ```
  - Server checks `faults()?.socketRefused()` first (`'unavailable'`).
  - Server hashes `session-token` with SHA-256 and queries `participants`:
    `WHERE session_token_hash = ? AND incident_id = ? AND left_at IS NULL`.
  - Missing, invalid, mismatched, or left participants are rejected at handshake with `Error('unauthorized')`.
  - On success, `socket.data` is bound to `{ participantId, incidentId }`, `droneCache` is lazy-loaded from `listAssignedDrones(db, incidentId)` if absent, and the socket joins room `incident:{incidentId}`.
- **Fail-Closed Telemetry Subscription (`CLIENT_EVENTS.SUBSCRIBE`):**
  - Every socket on `/incident` is governed by `isTopicAuthorised(topic, allowedDroneIds)` from `@cockpit/protocol`, where `allowedDroneIds` is **always** a `Set<string>` (never `null`).
  - `DEVICES_TOPIC` (`'devices'`) is allowed.
  - Telemetry topics must pass `parseTopic(topic)` and `allowedDroneIds.has(parsed.deviceId)`.
  - Unauthorised or malformed topics are silently denied **before** `socket.join(topic)` and **before** `retained.get(topic)`.

### `/` Default Namespace (Legacy Cockpit)

- **Cockpit Access Policy (`COCKPIT_AUTH_MODE` / `COCKPIT_AUTH_TOKEN`):**
  - Incident `session-token` credentials are **never** accepted on `/`.
  - Controlled by `COCKPIT_AUTH_MODE`:
    - `'token'`: `io.of('/').use(...)` requires `socket.handshake.auth['cockpit-token'] === COCKPIT_AUTH_TOKEN` (using `crypto.timingSafeEqual`); rejects otherwise with `Error('unauthorized')`.
    - `'disabled'`: `io.of('/').use(...)` rejects all connections with `Error('unauthorized')` (for incident-only deployments).
    - `'open'`: Unrestricted legacy cockpit behaviour (default when `cockpitAuth` is omitted, preserving `backend/tests/api.test.ts` and local single-user dev). **Do not use `'open'` in untrusted multi-user deployments.**
- **Broadcast & Fault Fan-out:**
  - `publish()` in `backend/src/socket/server.ts` emits to both `io.of('/')` and `io.of('/incident')`.
  - `kickClients()` disconnects sockets on both `io.of('/')` and `io.of('/incident')`.

---

## 2. Drone Unassignment & Server-Side Revocation Flow

On `DELETE /api/incidents/:id/drones/:droneId`:

1. `auth/middleware.ts` validates `X-Session-Token`, active incident status, and `commander` role (`403` otherwise).
2. `droneAssignmentService.unassignDrone(db, incidentId, droneId)` runs synchronously in a `db.transaction()`:
   - `DELETE FROM incident_drones WHERE incident_id = ? AND drone_id = ?`
   - `appendEvent(db, incidentId, 'drone_unassigned', actorId, { droneId })`
3. Only after DB commit succeeds, `app.ts` / `socket/server.ts`:
   - Refreshes `droneCache.set(incidentId, new Set(droneAssignmentService.listAssignedDrones(db, incidentId)))`.
   - Evicts every socket in room `incident:${incidentId}` on `/incident` from all joined rooms where `parseTopic(room)?.deviceId === droneId` (`socket.leave(room)`).
   - Emits `INCIDENT_EVENTS.DRONE_UNASSIGNED` (`{ incidentId, droneId }`) to `incident:${incidentId}`.
4. `deps.retained` (`RetainedStore`) is **not** cleared globally; future `Subscribe` or reconnect attempts are blocked by `isTopicAuthorised` before `retained.get(topic)`.
5. The same telemetry-room eviction runs on `incident:leave` (leaving socket) and `POST /api/incidents/:id/close` (all sockets in `incident:${id}`).

---

## 3. REST Endpoints & Auth

- **Auth Header:** `X-Session-Token` (validated in `backend/src/auth/middleware.ts`).
- **CORS:** `app.ts` must configure `allowedHeaders: ['Content-Type', 'X-Session-Token']`.
- **Closed Incidents:** `requireActiveIncident` rejects all mutating requests on closed incidents; `GET` history endpoints remain readable by past participants.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `POST` | `/api/incidents` | Public | Create incident + creator (`commander`); returns `{ incidentId, participantId, rawToken, inviteToken }` |
| `GET` | `/api/incidents` | Public / Token | List incidents |
| `POST` | `/api/incidents/:id/join` | Invite token | Join active incident; returns `{ sessionToken, participantId }` |
| `POST` | `/api/incidents/:id/rejoin` | `X-Session-Token` | Rejoin active session (`left_at IS NULL`) |
| `POST` | `/api/incidents/:id/close` | `X-Session-Token` (creator) | Transition status to `'closed'`, append `incident_closed`, evict room |
| `GET` | `/api/incidents/:id/history` | `X-Session-Token` | Read-only snapshot/events/messages/observations (works when closed) |
| `POST` | `/api/incidents/:id/messages` | `X-Session-Token` + active | Send group message or DM (`recipientId`) |
| `POST` | `/api/incidents/:id/observations` | `X-Session-Token` + active | Create geo-linked observation |
| `POST` | `/api/incidents/:id/drones` | `X-Session-Token` + active + commander | Assign drone (`assignDrone`) |
| `DELETE` | `/api/incidents/:id/drones/:droneId` | `X-Session-Token` + active + commander | Unassign drone (`unassignDrone`) + revoke subscriptions |

---

## 4. Shared Contracts (`protocol/src/index.ts`)

- `INCIDENT_EVENTS` — Socket.IO event name constants (`JOIN`, `LEAVE`, `MESSAGE`, `LOCATION`, `PRESENCE`, `SNAPSHOT`, `MSG_OUT`, `PART_ONLINE`, `PART_OFFLINE`, `PART_LOCATION`, `DRONE_ASSIGNED`, `DRONE_UNASSIGNED`, `EVENT`, `CLOSED`, `ERROR`).
- `SyncDatabase` & `DroneAssignmentService` — structural SQLite contract implemented by Agent 4 in `backend/src/incidents/drone-assignment.ts`.
- `CockpitAuthMode`, `CockpitSocketAuth`, `IncidentSocketAuth`, `isTopicAuthorised` — namespace auth and fail-closed subscription contracts.
- `FreshnessState` — `'live' | 'delayed' | 'stale' | 'disconnected' | 'unavailable'`.

---

## 5. File Ownership Matrix

| Owner | Files |
|---|---|
| **Agent 1 (Architect)** | `protocol/src/index.ts`, `backend/src/db/*`, `backend/drizzle.config.ts`, `backend/Dockerfile`, `docker-compose*.yml`, `.env.example`, `docs/api-contract.md`; reviews `backend/src/app.ts` and `backend/src/socket/server.ts` |
| **Agent 2 (Frontend)** | New pages/stores/hooks/components under `frontend/src/`; extends `App.tsx`, `CesiumMap.tsx`, `TelemetryPanel.tsx`, `VideoTile.tsx`, `socket-client.ts`, `testids.ts`, `config.ts` |
| **Agent 3 (Backend)** | `backend/src/{incidents,participants,messages,observations,events,auth}/*`, `backend/src/config.ts`, `backend/tests/{incidents,messages,socket-incidents}.test.ts`; extends `app.ts` and `socket/server.ts` |
| **Agent 4 (Drone Integration)** | `backend/src/incidents/drone-assignment.ts`, `backend/tests/drone-assignment.test.ts` |
| **Agent 5 (QA Automation)** | `playwright.config.ts`, `tests/{e2e,fixtures,helpers}/` |
| **Agent 6 (AI Evaluator)** | `tests/ai-evaluator/` |
| **Immutable** | `simulator/`, `video/`, `backend/src/control/`, `backend/src/socket/retained.ts`, `backend/tests/{api,faults}.test.ts`, `frontend/src/components/whep.ts`, `frontend/src/store/telemetry.store.ts`, `frontend/src/hooks/useDeviceSubscriptions.ts`, `frontend/src/pages/CockpitPage.tsx`, `frontend/src/api/client.ts` |
