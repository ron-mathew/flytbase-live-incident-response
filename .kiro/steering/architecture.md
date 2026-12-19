---
inclusion: always
---

# Architecture

## Locked stack — do not replace or rebuild

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript, Vite 5, Zustand 5, CesiumJS 1.122 |
| Routing | react-router-dom 6 |
| Real-time client | socket.io-client 4.8 |
| Backend | Express 4, Socket.IO 4.8, Node 20, tsx |
| Database | SQLite via better-sqlite3 + Drizzle ORM |
| Video | MediaMTX + WebRTC (WHEP) via whep.ts |
| Simulator | Existing simulator — zero modifications |
| Tests | Vitest (unit/integration), Playwright (E2E) |
| Container | Docker Compose — existing services unchanged |

## SQLite and better-sqlite3

- Use `better-sqlite3` (synchronous API). The synchronous API is required for atomic event sequencing.
- Dockerfile must add `RUN apk add --no-cache python3 make g++` before `npm ci` to build the native addon on Node 20 Alpine.
- Enable WAL mode: `db.pragma('journal_mode = WAL')` immediately after connection.
- Never introduce a separate database service.

## Event sequencing

- Maintain a per-incident in-memory sequence counter (`Map<incidentId, number>`).
- Allocate `seq` and INSERT the event row synchronously in the same call — no `await` between them.
- Populate the counter at startup from `SELECT incident_id, MAX(seq) FROM incident_events GROUP BY incident_id`.
- A `UNIQUE(incident_id, seq)` DB constraint acts as a safety net.

## Incident event history

- `incident_events` is append-only. The service layer exports only `appendEvent` and `getEvents` — no update or delete.
- Close an incident with `POST /api/incidents/:id/close` (status transition). Never issue `DELETE` on the incidents table.
- Foreign keys on `participants`, `messages`, `observations`, `incident_events` use `RESTRICT` (no cascade delete). `incident_drones` uses `CASCADE`.

## Socket.IO rooms

- Telemetry topics are plain strings used as room names (`flytbase/drone-1/telemetry/battery`, `devices`). Unchanged.
- Each incident uses one room named `incident:{uuid}`. The `incident:` prefix cannot collide with any telemetry topic.
- The `CLIENT_EVENTS.SUBSCRIBE` handler in `backend/src/socket/server.ts` is extended (not replaced) via an optional `getAuthorisedDroneIds` callback injected through `SocketDeps`. Sockets without the callback retain current unrestricted behaviour.

## Authorisation

- Session tokens: `crypto.randomBytes(32).toString('hex')` issued at join; SHA-256 hash stored in DB; raw token never persisted.
- `X-Session-Token` header on all incident REST calls; validated by `auth/middleware.ts`.
- Incident participants may only subscribe to telemetry for drones assigned to their incident.
- Closed incidents reject all write actions; read-only history remains accessible to past participants.

## Participant identity

- One `participants` row per person per incident. Multiple browser tabs share the same row via the same session token.
- Presence is aggregated from an in-memory `Map<participantId, Set<socketId>>`. A participant is ONLINE while at least one socket is active.
- Explicit leave sets `left_at`; network disconnect does not. A participant with `left_at IS NULL` can rejoin with their existing token.

## Boundaries — do not modify

- `simulator/` — all files
- `video/` — all files
- `backend/src/control/` — all files
- `backend/src/socket/retained.ts`
- `frontend/src/components/whep.ts`
- `frontend/src/store/telemetry.store.ts`
- `frontend/src/hooks/useDeviceSubscriptions.ts`
- Existing backend tests: `api.test.ts`, `faults.test.ts`
