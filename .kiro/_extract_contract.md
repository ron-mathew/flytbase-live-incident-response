All the facts are confirmed. Here is the implementation contract.

---

# Implementation Contract — FlytBase Live Incident Response Platform

All claims marked **[FACT]** are verified from source files. All claims marked **[DESIGN]** are approved architectural decisions. Unresolved items are marked **[OPEN]**.

---

## 0. Pre-Implementation State

**[FACT]** Confirmed absent from the workspace root:
- No `tests/` directory
- No `playwright.config.ts`
- `docs/` exists and contains only `docs/reference.md`

These must be created by their respective agents (Agents 5 and 6).

---

## 1. Database Schema and Migrations

### Driver Setup

**[DESIGN]** Use `better-sqlite3` (synchronous API). Required because `appendEvent` must allocate a sequence number and INSERT in one synchronous call with no `await` gap.

**[FACT]** `backend/Dockerfile` currently reads:
```
FROM node:20-alpine
RUN npm ci --omit=dev ...
```
No build tools are present. Agent 1 must add exactly this line before `npm ci`:
```dockerfile
RUN apk add --no-cache python3 make g++
```

**[DESIGN]** DB file at `/data/cockpit.db`. Enable WAL immediately after open:
```typescript
db.pragma('journal_mode = WAL');
```

Populate seq counters at startup (before `httpServer.listen`) from:
```sql
SELECT incident_id, MAX(seq) as max_seq FROM incident_events GROUP BY incident_id
```

### Schema (Drizzle ORM — `backend/src/db/schema.ts`)

```typescript
// incidents
{
  id:           text PK,                       // crypto.randomUUID()
  name:         text NOT NULL,
  description:  text NOT NULL DEFAULT '',
  status:       text('active'|'closed') DEFAULT 'active',
  created_at:   integer NOT NULL,
  closed_at:    integer,
  invite_token: text UNIQUE NOT NULL,          // randomBytes(16).toString('base64url')
  creator_id:   text NOT NULL,                 // FK → participants.id, set after participant INSERT
}
indexes: status_idx, created_at_idx

// participants
{
  id:                   text PK,
  incident_id:          text NOT NULL REFERENCES incidents(id),  // RESTRICT
  display_name:         text NOT NULL,
  role:                 text('commander'|'responder'|'observer') DEFAULT 'responder',
  session_token_hash:   text NOT NULL UNIQUE,  // sha256(rawToken) hex
  joined_at:            integer NOT NULL,
  left_at:              integer,               // NULL = active; set only on explicit leave
  last_seen:            integer NOT NULL,
  connected:            integer NOT NULL DEFAULT 1,  // 0|1
}
indexes: incident_idx, token_hash_idx, active_idx(incident_id, left_at)

// messages
{
  id:           text PK,
  incident_id:  text NOT NULL REFERENCES incidents(id),  // RESTRICT
  sender_id:    text NOT NULL REFERENCES participants(id),
  recipient_id: text REFERENCES participants(id),         // NULL = group; set = DM
  content:      text NOT NULL,
  created_at:   integer NOT NULL,
}
indexes: incident_idx, sender_idx, recipient_idx, incident+created_at_idx

// observations
{
  id:           text PK,
  incident_id:  text NOT NULL REFERENCES incidents(id),  // RESTRICT
  author_id:    text NOT NULL REFERENCES participants(id),
  content:      text NOT NULL,
  latitude:     real,
  longitude:    real,
  created_at:   integer NOT NULL,
}
indexes: incident_idx, author_idx

// incident_events (append-only)
{
  id:           text PK,
  incident_id:  text NOT NULL REFERENCES incidents(id),  // RESTRICT — not CASCADE
  seq:          integer NOT NULL,
  kind:         text NOT NULL,
  actor_id:     text,          // NULL for system events
  payload:      text NOT NULL DEFAULT '{}',  // JSON
  created_at:   integer NOT NULL,
}
indexes: incident+seq_idx, UNIQUE(incident_id, seq)

// incident_drones
{
  incident_id:  text NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  drone_id:     text NOT NULL,
  assigned_at:  integer NOT NULL,
  assigned_by:  text NOT NULL REFERENCES participants(id),
  PRIMARY KEY(incident_id, drone_id)
}
indexes: incident_idx
```

**[DESIGN]** FK behaviour: all history tables use `RESTRICT` (default — no `onDelete` in Drizzle). Only `incident_drones` uses `CASCADE`. Incidents are never hard-deleted; `POST /api/incidents/:id/close` is a status transition only.

---

## 2. Shared TypeScript Interfaces and Contracts

**[FACT]** `protocol/src/index.ts` currently exports 19 interfaces/types, 7 constants/arrays, and 2 functions. No incident-related types exist. All additions below go into this file only. Services never import from each other.

### Additions to `protocol/src/index.ts` (Agent 1 owns)

```typescript
// ── Event names ───────────────────────────────────────────────────────────────
export const INCIDENT_EVENTS = {
  // Client → Server
  JOIN:       'incident:join',
  LEAVE:      'incident:leave',
  MESSAGE:    'incident:message',
  LOCATION:   'incident:location',
  PRESENCE:   'incident:presence',
  // Server → Client
  SNAPSHOT:   'incident:snapshot',
  MSG_OUT:    'incident:message_out',
  PART_ONLINE:  'incident:participant_online',
  PART_OFFLINE: 'incident:participant_offline',
  PART_LOCATION:'incident:participant_location',
  DRONE_ASSIGNED:   'incident:drone_assigned',
  DRONE_UNASSIGNED: 'incident:drone_unassigned',
  EVENT:      'incident:event',
  CLOSED:     'incident:closed',
  ERROR:      'incident:error',
} as const;

// ── Core domain types ─────────────────────────────────────────────────────────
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
  sender_name: string;        // denormalised for display
  recipient_id: string | null;
  content: string;
  created_at: number;
}

export interface Observation {
  id: string;
  incident_id: string;
  author_id: string;
  author_name: string;        // denormalised for display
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
  messages: Message[];         // group messages only
  observations: Observation[];
  events: IncidentEvent[];
  assignedDroneIds: string[];
  lastSeq: number;
}

// ── Service contract ──────────────────────────────────────────────────────────
export interface DroneAssignmentService {
  assignDrone(
    db: BetterSqlite3.Database,
    incidentId: string,
    droneId: string,
    assignedBy: string
  ): void;  // synchronous — better-sqlite3
  unassignDrone(
    db: BetterSqlite3.Database,
    incidentId: string,
    droneId: string
  ): void;
  listAssignedDrones(
    db: BetterSqlite3.Database,
    incidentId: string
  ): string[];
}

// ── Socket auth ───────────────────────────────────────────────────────────────
export interface IncidentSocketAuth {
  'org-id': string;
  'session-token'?: string;   // present for incident participants
  'incident-id'?: string;
}

// ── Freshness ─────────────────────────────────────────────────────────────────
export type FreshnessState = 'live' | 'delayed' | 'stale' | 'disconnected' | 'unavailable';
```

**[OPEN — ITEM 1]** `BetterSqlite3.Database` type in the `DroneAssignmentService` interface requires `better-sqlite3` to be installed in `backend/` before Agent 1 can commit that interface. Agent 1 must coordinate the package addition with the Dockerfile change before Agents 3 and 4 begin drone-assignment work.

---

## 3. Socket.IO Rooms, Authentication, and Telemetry Authorisation

### Existing Default Namespace (unchanged behaviour)

**[FACT]** `socket-client.ts` connects with `auth: { 'org-id': orgId }`. The default namespace middleware checks only `faults()?.socketRefused()`. No auth field is validated today.

**[FACT]** The `CLIENT_EVENTS.SUBSCRIBE` handler (lines 47–53 of `server.ts`):
```typescript
socket.on(CLIENT_EVENTS.SUBSCRIBE, ({ topic }: { topic: string }) => {
  if (typeof topic !== 'string') return;
  socket.join(topic);                              // ← must guard before this
  const last = deps.retained.get(topic);
  if (last !== undefined) socket.emit(topic, last); // ← and before this
});
```

### Required Change to `SocketDeps`

**[DESIGN]** Agent 3 adds one optional field to `SocketDeps` (reviewed by Agent 1):

```typescript
export interface SocketDeps {
  // ... existing fields unchanged ...
  getAuthorisedDroneIds?: (socketId: string) => Set<string> | null;
  // null = plain cockpit socket, no restriction
  // Set<string> = incident participant; only listed droneIds allowed
}
```

The SUBSCRIBE handler extension inserts a guard **before** `socket.join`:

```typescript
socket.on(CLIENT_EVENTS.SUBSCRIBE, ({ topic }: { topic: string }) => {
  if (typeof topic !== 'string') return;

  if (deps.getAuthorisedDroneIds) {
    const allowed = deps.getAuthorisedDroneIds(socket.id);
    if (allowed !== null) {              // incident participant
      const parsed = parseTopic(topic); // null for 'devices'
      if (parsed !== null && !allowed.has(parsed.deviceId)) return; // silent reject
      // 'devices' (parseTopic → null) always passes through
    }
    // allowed === null: plain cockpit socket, no restriction
  }

  socket.join(topic);
  const last = deps.retained.get(topic);
  if (last !== undefined) socket.emit(topic, last);
});
```

**[FACT]** `parseTopic` returns `null` for `'devices'` (only 1 segment, fails the 4-part check). `parseTopic` is already exported from `protocol/src/index.ts` and must be imported in `server.ts`.

### Incident Rooms

**[DESIGN]** Room name pattern: `incident:{uuid}`. Cannot collide with telemetry topics (`{orgId}/{deviceId}/telemetry/{attribute}`) or `'devices'`.

The incident socket layer (implemented in Agent 3's `socket/server.ts` extension) maintains two in-memory maps alongside the room management:

```typescript
// Lives in the closure of the extended attachSocket (or in a module-level singleton passed via deps)
const socketParticipant = new Map<string, { participantId: string; incidentId: string }>();
const participantSockets = new Map<string, Set<string>>(); // participantId → socketIds
```

`getAuthorisedDroneIds` is implemented as a closure over `socketParticipant` and an in-memory drone assignment cache:
```typescript
const getAuthorisedDroneIds = (socketId: string): Set<string> | null => {
  const sp = socketParticipant.get(socketId);
  if (!sp) return null;  // not an incident participant
  return droneCache.get(sp.incidentId) ?? new Set();
};
```

**[DESIGN]** `droneCache` (a `Map<incidentId, Set<droneId>>`) is populated on `incident:join` from the DB and updated on drone assignment/unassignment events. It is never the source of truth — the DB is — but it avoids a synchronous DB read on every Subscribe event.

---

## 4. Participant Identity and Multi-Session Handling

### Identity Model

**[DESIGN]** One `participants` row per person per incident. Multiple browser tabs share that row via the same session token.

**Session token lifecycle:**
- Raw token: `crypto.randomBytes(32).toString('hex')` (64 hex chars)
- Stored in browser: `localStorage.setItem('session-token-${incidentId}', rawToken)`
- Stored in DB: `sha256(rawToken)` as hex (via Node `crypto.createHash('sha256')`)
- Raw token is never persisted anywhere on the server

**[FACT]** `socket-client.ts` `connect()` currently passes only `auth: { 'org-id': orgId }`. The incident flow does **not** pass the session token in socket auth at connection time (the existing connect call must stay unchanged). Instead, authentication happens on the `incident:join` event after connection:

```
Client emits: incident:join { incidentId, sessionToken, lastEventSeq? }
Server: hash lookup → join room → emit snapshot
```

This avoids modifying the `SocketClient.connect()` signature or the existing cockpit page connection.

### Join/Rejoin Flow

```
First join (invite link):
  POST /api/incidents/:id/join { inviteToken, displayName }
  → validate incident is active, inviteToken matches
  → INSERT participant (new UUID, hashed token, role='responder')
  → response: { sessionToken, participantId }

Rejoin (same person, same session):
  POST /api/incidents/:id/rejoin   Header: X-Session-Token
  → hash lookup → participant.left_at IS NULL check
  → UPDATE last_seen, connected=1
  → response: { participantId, role, incidentStatus }
  
  OR: client re-emits incident:join on socket reconnect with stored token
  → server re-validates, re-joins room, emits snapshot
```

### Explicit Leave vs Disconnect

| Event | `left_at` | `connected` | Can rejoin with same token? |
|---|---|---|---|
| `incident:leave` emitted | Set to `now()` | 0 | No — must use invite again |
| Socket disconnect (network) | Not changed | 0 | Yes |
| Last tab closed (all sockets gone) | Not changed | 0 | Yes |

### Presence Aggregation

```typescript
// Socket maps (in-memory, not in DB):
participantSockets: Map<participantId, Set<socketId>>

// A participant is ONLINE if:
participantSockets.get(id)?.size > 0

// DB connected column is updated lazily:
// Set to 1 when first socket joins incident room
// Set to 0 when last socket disconnects
```

Client heartbeat: `incident:presence { incidentId }` every **15 seconds**. Server updates `participant.last_seen`. Server sweep every **30 seconds**: mark `connected=0` for participants with `last_seen < now - 60s`.

---

## 5. Event Sequencing and Incident Closure

### Sequence Allocation

**[DESIGN]** `appendEvent` is in `backend/src/events/service.ts`, owned by Agent 3. It is synchronous (no `async`/`await`):

```typescript
// In-memory counter — module-level
const seqCounters = new Map<string, number>();

// Called once at startup from createApp, before httpServer.listen()
export function initSeqCounters(db: Database): void {
  const rows = db.prepare(
    'SELECT incident_id, MAX(seq) as max_seq FROM incident_events GROUP BY incident_id'
  ).all() as Array<{ incident_id: string; max_seq: number }>;
  for (const r of rows) seqCounters.set(r.incident_id, r.max_seq);
}

// Synchronous — no await, no async gap between counter increment and INSERT
export function appendEvent(
  db: Database,
  incidentId: string,
  kind: string,
  actorId: string | null,
  payload: Record<string, unknown>
): IncidentEvent {
  const seq = (seqCounters.get(incidentId) ?? 0) + 1;
  seqCounters.set(incidentId, seq);
  const event: IncidentEvent = {
    id: crypto.randomUUID(),
    incident_id: incidentId,
    seq,
    kind,
    actor_id: actorId,
    payload,
    created_at: Date.now(),
  };
  db.prepare(
    `INSERT INTO incident_events (id, incident_id, seq, kind, actor_id, payload, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(event.id, event.incident_id, event.seq, event.kind,
        event.actor_id, JSON.stringify(event.payload), event.created_at);
  return event;
}
```

The `UNIQUE(incident_id, seq)` DB index is a safety net. Node's single-threaded event loop guarantees no interleaving between the counter read and the INSERT in synchronous code.

### Incident Closure

```
POST /api/incidents/:id/close
  → auth: requireParticipant + requirActiveIncident
  → check participant.id === incident.creator_id (403 otherwise)
  → db.transaction(() => {
      UPDATE incidents SET status='closed', closed_at=now() WHERE id=?
      appendEvent(db, id, 'incident_closed', actorId, {})
    })
  → emit INCIDENT_EVENTS.CLOSED to room
  → io.of('/').in(`incident:${id}`).socketsLeave(`incident:${id}`)
  → response: { ok: true }
```

Closed incident enforcement:
- `requireActiveIncident` middleware checks `incident.status === 'active'` before all write operations
- `GET` endpoints (history, messages, observations) work on closed incidents — no active check
- `incident:join` on a closed incident returns `INCIDENT_EVENTS.ERROR { code: 'INCIDENT_CLOSED' }`

---

## 6. Drone Assignment and Freshness Responsibilities

### Drone Assignment (Agent 4)

`DroneAssignmentService` interface is committed by Agent 1 to `protocol/src/index.ts`. Agent 4 implements `backend/src/incidents/drone-assignment.ts` satisfying that interface. All three methods are synchronous (better-sqlite3).

Assignment events appended by Agent 4 via `import { appendEvent } from '../events/service.js'`:
- `drone_assigned`: `payload: { droneId }`
- `drone_unassigned`: `payload: { droneId }`

After assignment, Agent 4's service must notify the incident socket layer to update `droneCache`. This is done via a callback injected into `droneAssignmentService` at wiring time in `app.ts`:
```typescript
// In app.ts (Agent 3 wires this):
droneAssignmentService.onAssignmentChange = (incidentId, droneIds) => {
  droneCache.set(incidentId, new Set(droneIds));
};
```

**[OPEN — ITEM 2]** Agent 1 must decide whether `onAssignmentChange` is part of the `DroneAssignmentService` interface in `protocol/src/index.ts` or whether it is a separate callback type added in `app.ts`. If it goes in the interface, `DroneAssignmentService` becomes a class-like object; if it stays in `app.ts`, it is a local concern. Recommendation: keep it in `app.ts` as a local wiring concern. Add a note in `docs/api-contract.md`.

### Freshness Thresholds

**[FACT]** Telemetry rates from `simulator/src/world.ts`:
- `global_position`, `attitude`: every tick → 2 Hz (500 ms)
- `heartbeat`, `battery`, `flight_status`, `dock`: every even tick → 1 Hz (1000 ms)
- `GlobalPositionPayload.timestamp` and `HeartbeatPayload.device_heartbeat_timestamp` carry source timestamps
- `BatteryPayload` and `AttitudePayload` have **no timestamp field**

**[FACT]** `telemetry.store.ts` `DeviceData` has **no `receivedAt` tracking**. The store stores raw payloads only. Agent 2 must add a parallel `receivedAt` map to `telemetry.store.ts` or create `freshness.store.ts` that reads `Date.now()` when payloads arrive.

Recommended approach (avoids touching `telemetry.store.ts`): `freshness.store.ts` intercepts `applyPayload` via a Zustand middleware or subscribes to store changes. **[OPEN — ITEM 3]**: The cleanest path is a separate `receivedAt: Record<string, Partial<Record<TelemetryAttribute, number>>>` map in `freshness.store.ts`, updated by wrapping `applyPayload` in `useIncidentSocket.ts`. This needs Agent 2 to decide before writing `freshness.store.ts`.

**Freshness thresholds (defaults, configurable via `config.js`):**

| Telemetry | Live | Delayed | Stale | Disconnected | Unavailable |
|---|---|---|---|---|---|
| 2 Hz attrs | < 1500 ms | 1500–4000 ms | 4000–15000 ms | 15000–30000 ms | ≥ 30000 ms |
| 1 Hz attrs | < 1500 ms | 1500–4000 ms | 4000–15000 ms | 15000–30000 ms | ≥ 30000 ms |
| Source timestamp check | sourceAge < 1500 ms | sourceAge ≥ 1500 ms (even if arrived recently) | — | — | — |

**[FACT]** `WhepState = 'connecting' | 'playing' | 'reconnecting'`. `STALL_MS = 4000`. `RETRY_MS = 1500`. `whep.ts` is not modified.

Video freshness mapping (computed in `VideoTile.tsx` by Agent 2):

| Condition | User label |
|---|---|
| `VideoPayload.enabled === false` | `unavailable` |
| `WhepState === 'playing'` AND `currentTime` advancing | `live` |
| `WhepState === 'playing'` AND `currentTime` stalled < 4000 ms | `delayed` |
| `WhepState === 'reconnecting'` for < 10 s | `stale` |
| `WhepState === 'reconnecting'` for 10–30 s | `disconnected` |
| `WhepState === 'reconnecting'` for ≥ 30 s | `unavailable` |

---

## 7. File Ownership and Implementation Dependencies

### Single-Owner File Map

```
protocol/src/index.ts                          Agent 1 (write) — all others read
backend/src/db/schema.ts                       Agent 1
backend/src/db/client.ts                       Agent 1
backend/src/db/migrations/                     Agent 1 (drizzle-kit generates, Agent 1 commits)
backend/Dockerfile                             Agent 1 (+apk line only)
docker-compose.yml                             Agent 1 (+data volume)
docker-compose.override.yml                    Agent 1 (+db volume in dev)
.env.example                                   Agent 1 (+DB_PATH)
docs/api-contract.md                           Agent 1 (new file)

backend/src/app.ts                             Agent 3 (extends); Agent 1 reviews
backend/src/config.ts                          Agent 3 (adds DB_PATH)
backend/src/socket/server.ts                   Agent 3 (extends SUBSCRIBE + SocketDeps); Agent 1 reviews
backend/src/auth/middleware.ts                 Agent 3
backend/src/incidents/router.ts                Agent 3
backend/src/incidents/service.ts               Agent 3
backend/src/participants/router.ts             Agent 3
backend/src/participants/service.ts            Agent 3
backend/src/messages/router.ts                 Agent 3
backend/src/messages/service.ts                Agent 3
backend/src/observations/router.ts             Agent 3
backend/src/observations/service.ts            Agent 3
backend/src/events/service.ts                  Agent 3
backend/tests/incidents.test.ts                Agent 3
backend/tests/messages.test.ts                 Agent 3
backend/tests/socket-incidents.test.ts         Agent 3

backend/src/incidents/drone-assignment.ts      Agent 4
backend/tests/drone-assignment.test.ts         Agent 4

frontend/src/App.tsx                           Agent 2 (extends — routes only)
frontend/src/pages/IncidentListPage.tsx        Agent 2
frontend/src/pages/JoinPage.tsx                Agent 2
frontend/src/pages/IncidentRoomPage.tsx        Agent 2
frontend/src/pages/IncidentHistoryPage.tsx     Agent 2
frontend/src/store/incident.store.ts           Agent 2
frontend/src/store/freshness.store.ts          Agent 2
frontend/src/hooks/useFreshness.ts             Agent 2
frontend/src/hooks/useIncidentSocket.ts        Agent 2
frontend/src/api/incidents.ts                  Agent 2
frontend/src/components/IncidentHeader.tsx     Agent 2
frontend/src/components/ParticipantList.tsx    Agent 2
frontend/src/components/MessagePanel.tsx       Agent 2
frontend/src/components/ObservationPanel.tsx   Agent 2
frontend/src/components/IncidentTimeline.tsx   Agent 2
frontend/src/components/CesiumMap.tsx          Agent 2 (extends — participant markers, annotation pins)
frontend/src/components/TelemetryPanel.tsx     Agent 2 (extends — dynamic fields, freshness badges)
frontend/src/components/VideoTile.tsx          Agent 2 (extends — freshness label)
frontend/src/socket/socket-client.ts           Agent 2 (extends — incident events only)
frontend/src/testids.ts                        Agent 2 (extends — new keys only)
frontend/src/config.ts                         Agent 2 (extends — freshnessThresholds only)

tests/e2e/                                     Agent 5
tests/fixtures/                                Agent 5
tests/helpers/                                 Agent 5
playwright.config.ts                           Agent 5

tests/ai-evaluator/                            Agent 6

// NOBODY MODIFIES:
backend/src/control/           (all)
backend/src/socket/retained.ts
backend/tests/api.test.ts
backend/tests/faults.test.ts
frontend/src/components/whep.ts
frontend/src/store/telemetry.store.ts
frontend/src/hooks/useDeviceSubscriptions.ts
frontend/src/pages/CockpitPage.tsx
frontend/src/api/client.ts
simulator/                     (all)
video/                         (all)
```

### Implementation Order and Blockers

```
Phase 0 (no blockers):
  Agent 1: schema + protocol types + Dockerfile + docker-compose volume + docs/api-contract.md
  Agent 5: playwright.config.ts + tests/ scaffold + fixture helpers

Phase 1 (requires Phase 0 committed):
  Agent 3: DB client, auth middleware, incident CRUD, socket room extension
           → BLOCKER: protocol/src/index.ts must exist with INCIDENT_EVENTS and Incident types
           → BLOCKER: backend/src/db/schema.ts must be committed
  Agent 2: incident store + freshness store (can mock REST calls initially)
           → BLOCKER: protocol/src/index.ts must exist with INCIDENT_EVENTS and FreshnessState

Phase 2 (requires Phase 1):
  Agent 4: drone-assignment.ts
           → BLOCKER: DroneAssignmentService interface in protocol/src/index.ts
           → BLOCKER: backend/src/events/service.ts (appendEvent) from Agent 3
           → BLOCKER: backend-pkg must have better-sqlite3 installed
  Agent 2: wire real API calls + socket events (requires Agent 3 endpoints)

Phase 3 (requires Phase 2):
  Agent 2: DM UI, history page, closure UI
  Agent 3: incident closure, read-only enforcement
  Agent 5: E2E scenarios (requires complete UI + backend)

Phase 4 (requires Phase 3):
  Agent 6: AI evaluator (requires Agent 5's JSON reporter schema to be committed)
  All: bug fixes from E2E run
```

### Review Gates

| Gate | Approver | Triggering change |
|---|---|---|
| `protocol/src/index.ts` changes | Agent 1 | Before any consumer imports the new types |
| `backend/src/app.ts` changes | Agent 1 | Before merging Agent 3's extension |
| `backend/src/socket/server.ts` changes | Agent 1 | Before merging Agent 3's SUBSCRIBE extension |
| Agent 5 evidence JSON schema | Agent 5 | Before Agent 6 starts building the evaluator |

---

## Open Items (Flagged, Not Guessed)

| # | Item | Decision needed by |
|---|---|---|
| 1 | `better-sqlite3` package must be added to `backend/package.json` before Agent 1 can commit `DroneAssignmentService` with the correct DB type. Coordinate timing. | Agent 1 |
| 2 | `onAssignmentChange` callback: include in `DroneAssignmentService` interface or wire locally in `app.ts`? Affects whether `protocol/src/index.ts` has a dependency on `better-sqlite3` types. | Agent 1 |
| 3 | `receivedAt` timestamps for freshness: add to `telemetry.store.ts` (modifies a locked file) vs manage entirely in `freshness.store.ts` (no locked-file change). The `telemetry.store.ts` is listed as "NOBODY MODIFIES" in the steering files. Agent 2 must implement freshness tracking without touching `telemetry.store.ts`. | Agent 2 |
| 4 | CORS `allowedHeaders`: `backend/src/app.ts` currently uses `cors({ origin })` with no `allowedHeaders`. Adding `X-Session-Token` requires passing `allowedHeaders: ['Content-Type', 'X-Session-Token']`. This is a one-line change to `app.ts` (Agent 3's extension). Confirm this is in scope. | Agent 3 |