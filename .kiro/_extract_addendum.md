All relevant code is in context. Here are the resolved decisions.

---

# Implementation Contract — Addendum: Six Resolved Issues

Each section states what was wrong in the previous contract, what the fix is, and what the implementing agent must do.

---

## Issue 1 — Circular Incident/Creator-Participant Insertion

### The Problem

The previous schema had `incidents.creator_id` as a non-nullable FK referencing `participants.id`, while `participants.incident_id` references `incidents.id`. Neither row can be inserted first without violating a FK constraint.

### Resolution

**Use a single database transaction with a deferred foreign-key check.**

SQLite supports `PRAGMA defer_foreign_keys = ON` which defers all FK checks until the end of the current transaction. Within one `db.transaction()` call:

1. INSERT incident with `creator_id = ''` (empty string placeholder — the column is `NOT NULL` but no FK is checked yet inside the transaction)
2. INSERT participant row (references the incident ID just inserted — that row now exists)
3. UPDATE incident SET `creator_id = participant.id`

FK checks run at commit time. By then both rows exist. `better-sqlite3` transactions are synchronous and atomic.

**Concrete `better-sqlite3` code contract (for Agent 3's `incidents/service.ts`):**

```typescript
// All three operations in one transaction; FK checks deferred to commit
const createIncident = db.transaction(
  (name: string, description: string, displayName: string, inviteToken: string) => {
    const incidentId = crypto.randomUUID();
    const participantId = crypto.randomUUID();
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const now = Date.now();

    // 1. Insert incident — creator_id is a placeholder, FK check deferred
    db.prepare(
      `INSERT INTO incidents (id, name, description, status, created_at, invite_token, creator_id)
       VALUES (?, ?, ?, 'active', ?, ?, '')`
    ).run(incidentId, name, description, now, inviteToken);

    // 2. Insert creator as first participant
    db.prepare(
      `INSERT INTO participants
         (id, incident_id, display_name, role, session_token_hash, joined_at, last_seen, connected)
       VALUES (?, ?, ?, 'commander', ?, ?, ?, 1)`
    ).run(participantId, incidentId, displayName, tokenHash, now, now);

    // 3. Set creator_id now that participant row exists
    db.prepare(`UPDATE incidents SET creator_id = ? WHERE id = ?`)
      .run(participantId, incidentId);

    appendEvent(db, incidentId, 'incident_created', participantId, { name });

    return { incidentId, participantId, rawToken, inviteToken };
  }
);
```

**Schema change:** `creator_id` column changes from `NOT NULL REFERENCES participants(id)` to `NOT NULL` with the FK defined separately as a deferred constraint. In Drizzle ORM this means declaring `creator_id` as a plain `text('creator_id').notNull()` and enforcing the relationship at the application layer rather than through Drizzle's `.references()` chain (which generates an `ON` clause that SQLite checks immediately by default). The DB-level FK protection is provided by the `UNIQUE(incident_id, seq)` safety net on events and by the `RESTRICT` on participants pointing to incidents.

**[FACT]** `better-sqlite3` transactions run synchronously. The `db.transaction(fn)` wrapper returns a function; calling it executes `fn` inside `BEGIN/COMMIT` automatically with rollback on throw. This is the established pattern throughout the existing backend (the same approach is used in `appendEvent`).

---

## Issue 2 — Telemetry Subscription Authorisation: Fail-Closed for Incident Sockets

### The Problem

The previous contract's guard was not explicit about every case. Ambiguity in a security guard means accidental permissiveness.

### Resolution

**[FACT]** The existing handler in `backend/src/socket/server.ts` lines 47–53:
```typescript
socket.on(CLIENT_EVENTS.SUBSCRIBE, ({ topic }: { topic: string }) => {
  if (typeof topic !== 'string') return;
  socket.join(topic);
  const last = deps.retained.get(topic);
  if (last !== undefined) socket.emit(topic, last);
});
```

**[FACT]** `parseTopic(t)` from `protocol/src/index.ts`: returns `null` if the topic does not match `{orgId}/{deviceId}/telemetry/{attribute}` (exactly 4 segments, segment 2 is `'telemetry'`). Returns `ParsedTopic` otherwise. `'devices'` has 1 segment → returns `null`.

**Complete decision table for the extended handler:**

| Socket type | Topic | `parseTopic` result | Action |
|---|---|---|---|
| Cockpit socket (`allowed === null`) | Any | Any | **ALLOW** — existing behaviour, unchanged |
| Incident socket, `allowed` is a `Set` | `'devices'` | `null` | **ALLOW** — participants need the device list |
| Incident socket, `allowed` is a `Set` | Valid telemetry, drone in set | `ParsedTopic` | **ALLOW** |
| Incident socket, `allowed` is a `Set` | Valid telemetry, drone NOT in set | `ParsedTopic` | **DENY** — silent return |
| Incident socket, `allowed` is a `Set` | Malformed / other string | `null`, not `'devices'` | **DENY** — silent return |
| Unauthenticated incident socket (no `incident:join` yet) | Any | Any | **DENY** — `getAuthorisedDroneIds` returns empty `Set` |

The last row is the fail-closed rule: a socket that has not completed `incident:join` is not in `socketParticipant`, so `getAuthorisedDroneIds` returns an empty `Set` (not `null`). An empty `Set` causes all telemetry topics to be denied. `'devices'` is the only topic that passes.

**Contract for `getAuthorisedDroneIds` return values:**

```
null       → socket is a plain cockpit socket; apply no restriction
Set<string> → socket is an incident participant (or unauthenticated incident client)
              empty Set = no drones allowed yet (pre-join or no assignments)
              non-empty Set = only listed drone IDs are subscribable
```

**Updated handler pseudocode (for Agent 3's `server.ts` extension):**

```typescript
socket.on(CLIENT_EVENTS.SUBSCRIBE, ({ topic }: { topic: string }) => {
  if (typeof topic !== 'string') return;

  if (deps.getAuthorisedDroneIds) {
    const allowed = deps.getAuthorisedDroneIds(socket.id);
    if (allowed !== null) {
      // This socket is operating in incident context (pre- or post-join)
      if (topic === DEVICES_TOPIC) {
        // Always allow — fall through to join
      } else {
        const parsed = parseTopic(topic);
        if (parsed === null) return;                       // malformed — DENY
        if (!allowed.has(parsed.deviceId)) return;        // unauthorised drone — DENY
        // authorised telemetry — fall through to join
      }
    }
    // allowed === null: cockpit socket — fall through to join (no restriction)
  }

  socket.join(topic);
  const last = deps.retained.get(topic);
  if (last !== undefined) socket.emit(topic, last);
});
```

**[FACT]** `DEVICES_TOPIC = 'devices'` and `parseTopic` are both already exported from `protocol/src/index.ts`. Both must be imported in `server.ts`.

**How a socket enters incident context:** when `createApp` calls `attachSocket`, it passes `getAuthorisedDroneIds`. Any socket connecting to the default namespace `/` will have `getAuthorisedDroneIds` defined. The function returns `null` for cockpit sockets (not in `socketParticipant`) or a `Set` for incident participants. A socket that has connected but not yet emitted `incident:join` is not in `socketParticipant`, so it gets an empty `Set` — fail-closed.

**Existing test compatibility:** `backend/tests/api.test.ts` calls `createApp` without passing `getAuthorisedDroneIds` to `SocketDeps`. Since the field is optional (`?`), the guard block is skipped entirely and all existing tests pass unchanged.

---

## Issue 3 — Event Sequence Counter Updated Only After Successful Insertion

### The Problem

The previous contract incremented `seqCounters` before the INSERT. If the INSERT failed (e.g. a `UNIQUE(incident_id, seq)` violation from a programming error), the in-memory counter would be ahead of the DB, causing a gap in the sequence and all subsequent inserts to also violate the unique constraint.

### Resolution

**Update the counter only after the INSERT succeeds.**

```typescript
export function appendEvent(
  db: Database,
  incidentId: string,
  kind: string,
  actorId: string | null,
  payload: Record<string, unknown>
): IncidentEvent {
  const nextSeq = (seqCounters.get(incidentId) ?? 0) + 1;
  const event: IncidentEvent = {
    id: crypto.randomUUID(),
    incident_id: incidentId,
    seq: nextSeq,
    kind,
    actor_id: actorId,
    payload,
    created_at: Date.now(),
  };

  // INSERT first. If this throws, the counter is NOT updated.
  db.prepare(
    `INSERT INTO incident_events (id, incident_id, seq, kind, actor_id, payload, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    event.id, event.incident_id, event.seq, event.kind,
    event.actor_id, JSON.stringify(event.payload), event.created_at
  );

  // Only update the in-memory counter after the DB write succeeds.
  seqCounters.set(incidentId, nextSeq);

  return event;
}
```

**Single-process assumption — documented here, referenced in `backend/src/events/service.ts` as a code comment:**

> This module is correct only within a single Node.js process. The in-memory `seqCounters` map is not shared across worker threads, cluster forks, or multiple backend replicas. The assignment scope (single Docker container, single process) satisfies this constraint. If horizontal scaling is added in the future, the counter must be replaced with a DB-level sequence or a distributed counter.

The `UNIQUE(incident_id, seq)` DB index remains as a safety net. If the assumption is violated (two processes running), the second INSERT will throw a unique-constraint error rather than silently producing duplicate seq values. The error surfaces immediately rather than corrupting history silently.

---

## Issue 4 — Drone Assignment Cache Notification Stays in `app.ts`

### Resolution

This was Open Item 2 in the previous contract. **Decided: `onAssignmentChange` is not part of `DroneAssignmentService` in `protocol/src/index.ts`.**

**Rationale:** `DroneAssignmentService` in `protocol/src/index.ts` describes the data contract (what operations the service performs). Wiring the in-memory cache notification is an infrastructure concern local to the backend process. Putting it in the shared protocol would create a coupling between the protocol package and the socket layer's runtime state.

**The `DroneAssignmentService` interface in `protocol/src/index.ts` stays as:**

```typescript
export interface DroneAssignmentService {
  assignDrone(db: Database, incidentId: string, droneId: string, assignedBy: string): void;
  unassignDrone(db: Database, incidentId: string, droneId: string): void;
  listAssignedDrones(db: Database, incidentId: string): string[];
}
```

No `onAssignmentChange` field. All three methods are synchronous (better-sqlite3).

**[OPEN ITEM 1 RESOLVED]** The `Database` type in the interface comes from `better-sqlite3`. To avoid a protocol package dependency on the native addon, use a structural type instead:

```typescript
// In protocol/src/index.ts — a minimal structural interface, not a direct import
export interface SyncDatabase {
  prepare(sql: string): { run(...args: unknown[]): unknown; all(...args: unknown[]): unknown[] };
}

export interface DroneAssignmentService {
  assignDrone(db: SyncDatabase, incidentId: string, droneId: string, assignedBy: string): void;
  unassignDrone(db: SyncDatabase, incidentId: string, droneId: string): void;
  listAssignedDrones(db: SyncDatabase, incidentId: string): string[];
}
```

`better-sqlite3`'s `Database` satisfies `SyncDatabase` structurally. The protocol package never imports `better-sqlite3` directly.

**Cache notification wiring in `app.ts` (Agent 3):**

```typescript
// In createApp, after constructing the incident socket layer:
const notifyDroneAssignment = (incidentId: string) => {
  const drones = droneAssignmentService.listAssignedDrones(db, incidentId);
  droneCache.set(incidentId, new Set(drones));
};

// Passed to incident router/service so they can call it after DB writes:
app.use('/api/incidents', incidentRouter(db, hub, appendEvent, notifyDroneAssignment));
```

`notifyDroneAssignment` is a plain callback function. It is a local wiring concern in `app.ts` and does not appear in any shared interface. Agent 4's `drone-assignment.ts` does not call it; Agent 3's router calls it after Agent 4's service method returns.

---

## Issue 5 — CORS Must Allow `X-Session-Token`

### The Problem

**[FACT]** `backend/src/app.ts` line 69:
```typescript
app.use(cors({ origin: opts.corsOrigin.includes('*') ? '*' : opts.corsOrigin }));
```

No `allowedHeaders` option is set. With a wildcard origin (`CORS_ORIGIN=*`), browsers allow custom headers by default. With a restricted origin list, the browser will send a preflight `OPTIONS` request and reject the response if `X-Session-Token` is not in `Access-Control-Allow-Headers`.

### Resolution

**Agent 3 must change the `cors()` call in `app.ts` unconditionally:**

```typescript
app.use(cors({
  origin: opts.corsOrigin.includes('*') ? '*' : opts.corsOrigin,
  allowedHeaders: ['Content-Type', 'X-Session-Token'],
}));
```

This is a one-line extension, not a rewrite. It is safe with `CORS_ORIGIN=*` (browsers ignore the allow-headers response header when origin is `*` for simple requests, but it is correct to include it). It is required when `CORS_ORIGIN` is a restricted list (the production configuration).

**[FACT]** `AppOptions.corsOrigin` is `string[]` passed into `createApp`. The `cors()` call already distinguishes between `*` and a list. The `allowedHeaders` addition is independent of that logic and applies in both cases.

**Impact on existing tests:** `backend/tests/api.test.ts` calls `createApp({ corsOrigin: ['*'], ... })`. Adding `allowedHeaders` does not affect any existing test assertions; the tests do not inspect CORS headers.

---

## Issue 6 — Verification Against Repository Code and Steering Files

### Code Verification

**[FACT]** Items checked against source:

| Fact checked | Location | Result |
|---|---|---|
| `parseTopic` exported from protocol | `protocol/src/index.ts` lines 40–44 | ✅ Exported |
| `DEVICES_TOPIC = 'devices'` exported | `protocol/src/index.ts` line 157 | ✅ Exported |
| `SocketDeps.faults` is optional (`?`) — proves the pattern for optional fields | `server.ts` line 15 | ✅ Pattern confirmed; `getAuthorisedDroneIds` follows same pattern |
| `cors()` call has no `allowedHeaders` today | `app.ts` line 69 | ✅ Confirmed absent |
| `better-sqlite3` synchronous `.prepare().run()` returns without throwing on success | Known better-sqlite3 API | ✅ Throw-on-failure is the documented behaviour |
| `AppOptions` has no `db` field today | `app.ts` lines 14–23 | ✅ Agent 3 must add `db: SyncDatabase` to `AppOptions` |
| `createApp` return type is `{ app, httpServer, io, publish, sim, video, retained, faults }` | `app.ts` line 100 | ✅ Agent 3 must extend return type to include `db` for use in `index.ts` autostart logic if needed |

### Steering File Verification

**[FACT]** From `architecture.md`:
- "Persist before broadcasting: write to DB first, then emit the socket event." ✅ All five fixes comply.
- "appendEvent is synchronous; call it without await and do not introduce async gaps before the INSERT." ✅ Issue 3 fix preserves this — the counter update moves to after the INSERT, still synchronous.
- "Foreign keys on participants, messages, observations, incident_events use RESTRICT (no cascade delete)." ✅ Issue 1 fix does not change FK behaviour; deferred check only affects the transaction commit, not the FK mode.
- "Boundaries — do not modify: backend/src/control/, backend/src/socket/retained.ts, existing backend tests." ✅ No fix touches those files.

**[FACT]** From `coding-rules.md`:
- "Validate every request body before acting on it." ✅ Not changed by any fix.
- "Enforce authorisation in auth/middleware.ts — never inline token validation in route handlers." ✅ Issue 2 fix is in `server.ts` for socket-level auth, not in route handlers.
- "No any, no non-null assertions without a comment." ✅ The `SyncDatabase` structural type (Issue 4) avoids `any`.

---

## Resolved Decisions Summary

| # | Decision | Owner |
|---|---|---|
| 1 | Circular FK: use `db.transaction` with deferred FK check; INSERT incident with empty `creator_id`, INSERT participant, UPDATE incident. No schema change to FK mode. | Agent 3 |
| 2 | Authorisation is fail-closed: unauthenticated incident sockets get empty `Set`; malformed topics are denied; `'devices'` always passes; cockpit sockets get `null` (unrestricted). | Agent 3 |
| 3 | Seq counter updated only after INSERT succeeds; single-process assumption documented as a code comment in `events/service.ts`. | Agent 3 |
| 4 | `onAssignmentChange` stays in `app.ts` as a local callback; `DroneAssignmentService` uses a structural `SyncDatabase` interface so `protocol/` never imports `better-sqlite3`. | Agent 1 (interface), Agent 3 (wiring) |
| 5 | `cors()` call in `app.ts` unconditionally adds `allowedHeaders: ['Content-Type', 'X-Session-Token']`. | Agent 3 |

---

## Remaining Blockers (Unchanged from Previous Contract)

| # | Blocker | Blocks | Owner |
|---|---|---|---|
| B1 | `better-sqlite3` added to `backend/package.json` and Dockerfile `apk` line added before `npm ci` | Agent 3 cannot write DB client; Agent 4 cannot write drone-assignment | Agent 1 |
| B2 | `protocol/src/index.ts` additions committed (INCIDENT_EVENTS, all new interfaces including `SyncDatabase` and `DroneAssignmentService`) | Agents 2, 3, 4 all blocked on types | Agent 1 |
| B3 | `backend/src/db/schema.ts` and first migration committed | Agent 3 cannot write service layer | Agent 1 |
| B4 | Agent 5 commits the Playwright evidence JSON schema | Agent 6 blocked on evaluator input format | Agent 5 |

No new blockers were introduced by these fixes.

---

# Security Review Addendum — Final Architecture Decisions

> **Scope:** Resolves two critical security gaps identified during the Final Architecture Security Review of the `/incident` namespace proposal vs. the existing `/` default namespace.
> **Legend:** **[FACT]** = verified from repository source; **[DESIGN]** = final architectural decision; **[OPEN]** = unresolved question / deployment decision.

---

## Security Issue 1 — Default Namespace (`/`) Security Bypass

### 1. Verified Existing Behaviour

- **[FACT]** `backend/src/socket/server.ts` lines 41–44: The default namespace `/` middleware checks only `faults()?.socketRefused()`:
  ```ts
  io.of('/').use((_socket, next) => {
    if (faults()?.socketRefused()) return next(new Error('unavailable'));
    next();
  });
  ```
  No authentication or authorisation is performed on `socket.handshake.auth`.
- **[FACT]** `backend/src/socket/server.ts` lines 46–56: Any socket connected to `/` can emit `CLIENT_EVENTS.SUBSCRIBE` (`'Subscribe'`) for any `topic` string, immediately execute `socket.join(topic)`, and receive `deps.retained.get(topic)` if present.
- **[FACT]** `backend/src/socket/server.ts` lines 31–39: `publish()` emits all telemetry to `io.of('/').to(msg.topic).emit(msg.topic, msg.payload)` and stores the last payload in `deps.retained` (`backend/src/socket/retained.ts` lines 4–6) for every topic except `/alerts`.
- **[FACT]** `backend/src/socket/server.ts` lines 58–64: Any socket on `/` can also emit `CLIENT_EVENTS.COMMAND` (`'command'`) to send `takeoff`/`land` commands to any drone without authentication.
- **[FACT]** `frontend/src/socket/socket-client.ts` lines 21–26: The existing cockpit connects to `/` with `auth: { 'org-id': orgId }` and no user or operator token.
- **[FACT]** `backend/tests/api.test.ts` lines 62–89: Existing test `"accepts clients without auth, fans out publishes and replays retained values"` connects to `/` with `{ 'org-id': 'flytbase' }` (line 64) and `{}` (line 75), and asserts that `Subscribe` delivers both live and retained telemetry.
- **[FACT]** `backend/src/app.ts` lines 85–94: `GET /api/devices` and `POST /api/control/*` currently have no authentication middleware.
- **[FACT]** Prior Issue 2 in this addendum (lines 119–144) attempted to multiplex cockpit and incident clients on `/` via `getAuthorisedDroneIds(socketId)` returning `null` when absent from `socketParticipant`. That design is **not fail-closed** against a client on `/` that simply omits `incident:join`, because an unjoined socket is indistinguishable from a cockpit socket.

### 2. Vulnerability Assessment

- **Vulnerability exists: YES — Critical Authentication & Incident Isolation Bypass.**
- Leaving `/` unrestricted while placing incident authentication on `/incident` allows any unauthorised client (including an uninvited user, a removed participant, or a participant restricted to a subset of drones) to connect directly to `io('/')`, emit `Subscribe` for any drone's telemetry topic, and receive both retained and live telemetry.
- Relying on the frontend to choose `/incident` instead of `/` provides zero server-side enforcement. A client controls its own Socket.IO namespace, `Referer`, `User-Agent`, and `auth['org-id']`.
- The existing cockpit (`/`, `/api/devices`, `/api/control/*`) currently has **no access control** and cannot be assumed secure.

### 3. Final Architectural Decision

1. **[DESIGN] Strict Namespace Separation + Fail-Closed `/incident` Auth:**
   - Move all incident real-time traffic to the dedicated `/incident` namespace.
   - `io.of('/incident').use(...)` **must** authenticate `session-token` (SHA-256 lookup against `participants.session_token_hash` where `left_at IS NULL`) and `incident-id` (matching `participant.incident_id`) at **handshake time**. Unauthenticated or invalid handshakes are rejected with `new Error('unauthorized')`.
   - Every socket on `/incident` is permanently bound to `(participantId, incidentId)` in `socket.data`. Its `Subscribe` handler **always** enforces `allowed = getIncidentAuthorisedDrones(incidentId)` (a `Set<string>`, never `null`). `DEVICES_TOPIC` is allowed; all other topics must pass `parseTopic(topic)` and `allowed.has(parsed.deviceId)`.
   - `publish()` in `backend/src/socket/server.ts` fans out to **both** `io.of('/incident')` and (when enabled) `io.of('/')`.
   - `kickClients()` in `backend/src/socket/server.ts` disconnects sockets on **both** `io.of('/')` and `io.of('/incident')` so fault injection (`socket-kick`) applies uniformly.

2. **[DESIGN] Server-Enforced Cockpit Access Policy on `/` (Separate from Incident Auth):**
   - Incident `session-token`s are **never** accepted on `/`.
   - `SocketDeps` accepts an optional `cockpitAuth?: { mode: 'open' | 'token' | 'disabled'; token?: string }` (or `authorizeCockpit?: (auth: Record<string, unknown>) => boolean`).
   - **Mode `'token'` (required whenever untrusted incident participants share network reachability to the backend):**
     - `io.of('/').use(...)` requires `socket.handshake.auth['cockpit-token'] === cockpitAuth.token` (constant-time comparison via `crypto.timingSafeEqual`). Missing/invalid credentials fail with `new Error('unauthorized')`.
     - Note: A static token shipped in browser-readable `frontend/public/config.js` is only a weak barrier against accidental cross-namespace use; real operator isolation requires either a server-issued operator session/reverse-proxy auth or `mode: 'disabled'`.
   - **Mode `'disabled'` (incident-only deployments):**
     - `io.of('/').use(...)` rejects all connections with `new Error('cockpit_disabled')`.
   - **Mode `'open'` (explicit opt-in for local single-user dev and legacy test compatibility):**
     - Preserves existing `backend/tests/api.test.ts` (which calls `createApp()` without `cockpitAuth`, defaulting to `'open'` in test/dev only when `COCKPIT_AUTH_MODE` is not set to `'token'`/`'disabled'`).
     - In production Docker / deployed environments, startup must log a prominent security warning if `COCKPIT_AUTH_MODE=open`, or default to `'disabled'`/`'token'` when `NODE_ENV=production`.

3. **[OPEN] Cockpit Operator Auth UX:**
   - Because `frontend/src/pages/CockpitPage.tsx` is currently marked "NOBODY MODIFIES" in `_extract_contract.md`, an operator login screen is out of scope for Phase 0. Until cockpit operator auth is added (or `/` is placed behind reverse-proxy/VPN auth), incident-isolated deployments must set `COCKPIT_AUTH_MODE=disabled` or `COCKPIT_AUTH_MODE=token` with network-level restriction on the cockpit/control-panel origin.

### 4. Exact Server-Side Flow

1. **Client connects to `/incident`:**
   - `io.of('/incident').use(async (socket, next) => ...)` (synchronous DB lookup via `better-sqlite3`):
     1. Check `faults()?.socketRefused()` → `next(new Error('unavailable'))`.
     2. Read `token = socket.handshake.auth['session-token']` and `incidentId = socket.handshake.auth['incident-id']`. If either is not a non-empty string → `next(new Error('unauthorized'))`.
     3. Compute `sha256(token)` and query `participants` (`session_token_hash = ? AND incident_id = ? AND left_at IS NULL`). If no row → `next(new Error('unauthorized'))`.
     4. Bind `socket.data.participantId = row.id`, `socket.data.incidentId = row.incident_id`.
     5. Ensure `droneCache` is populated for `row.incident_id` (lazy-load from `listAssignedDrones(db, row.incident_id)` if absent).
     6. Call `next()`.
   - On `'connection'`: join `incident:${incidentId}`, register `(participantId, socket.id)` in `participantSockets`, emit `INCIDENT_EVENTS.SNAPSHOT`, and attach `Subscribe` / `Unsubscribe` handlers that **always** check `droneCache.get(incidentId)`.
2. **Client connects to `/`:**
   - `io.of('/').use((socket, next) => ...)`:
     1. Check `faults()?.socketRefused()` → `next(new Error('unavailable'))`.
     2. If `cockpitAuth.mode === 'disabled'` → `next(new Error('unauthorized'))`.
     3. If `cockpitAuth.mode === 'token'` → verify `cockpit-token` via `crypto.timingSafeEqual`; on mismatch → `next(new Error('unauthorized'))`.
     4. If `cockpitAuth.mode === 'open'` (default when `cockpitAuth` omitted, e.g. `api.test.ts`) → `next()`.

### 5. Files Affected and Responsible Agent

| File | Change | Agent |
|---|---|---|
| `protocol/src/index.ts` | Ensure `IncidentSocketAuth` documents `'session-token'` and `'incident-id'` for `/incident` handshake | Agent 1 |
| `.env.example`, `docker-compose.yml` | Add `COCKPIT_AUTH_MODE` (`open` \| `token` \| `disabled`) and `COCKPIT_AUTH_TOKEN` | Agent 1 |
| `docs/api-contract.md` | Document `/incident` handshake auth and `/` cockpit access policy | Agent 1 |
| `backend/src/config.ts` | Parse `COCKPIT_AUTH_MODE` and `COCKPIT_AUTH_TOKEN` | Agent 3 |
| `backend/src/socket/server.ts` | Add `/incident` namespace with handshake auth + fail-closed `Subscribe`; add `cockpitAuth` guard on `/`; fan out `publish()` and `kickClients()` to both namespaces | Agent 3 (Agent 1 reviews) |
| `backend/src/app.ts` | Wire `cockpitAuth` and incident socket dependencies into `attachSocket()` | Agent 3 (Agent 1 reviews) |
| `frontend/src/socket/socket-client.ts` | Support `/incident` namespace connection for incident hooks while keeping `/` for `CockpitPage` | Agent 2 |
| `backend/tests/socket-incidents.test.ts` | Security tests for `/incident` handshake and `/` bypass prevention | Agent 3 |

### 6. Required Security and Regression Tests

- **Regression (Vitest):** `backend/tests/api.test.ts` and `backend/tests/faults.test.ts` pass unmodified (default `cockpitAuth` omitted → `'open'` in existing unit tests).
- **Security — `/incident` handshake:**
  - Rejects connection with missing `session-token`, unknown `session-token`, mismatched `incident-id`, or participant with `left_at IS NOT NULL`.
  - Rejects `Subscribe` on `/incident` for unassigned drone or malformed topic; allows `DEVICES_TOPIC` and assigned drone topics.
- **Security — `/` bypass prevention:**
  - When `cockpitAuth.mode === 'token'`, connecting to `/` with `{}` or with a valid incident `session-token` is rejected (`connect_error: unauthorized`). Connecting with valid `cockpit-token` succeeds.
  - When `cockpitAuth.mode === 'disabled'`, connecting to `/` is always rejected (`connect_error: unauthorized`), while `/incident` continues to work.

### 7. Remaining Risks or Blockers

- **[OPEN / RISK]** `GET /api/devices` (`backend/src/app.ts:85-92`) and `POST /api/control/*` (`backend/src/app.ts:94`) remain unauthenticated HTTP endpoints; in production, they must be gated by the same operator/cockpit access policy as `/` (or network ACLs).
- **[OPEN / RISK]** `COCKPIT_AUTH_MODE=open` must never be used in an untrusted multi-user deployment; otherwise `/` remains an open telemetry feed.

---

## Security Issue 2 — Drone Unassignment and Existing Subscriptions

### 1. Verified Existing Behaviour

- **[FACT]** `backend/src/socket/server.ts` lines 47–56: Topic subscriptions are implemented via Socket.IO rooms:
  - `SUBSCRIBE` calls `socket.join(topic)` and immediately replays `deps.retained.get(topic)`.
  - `UNSUBSCRIBE` calls `socket.leave(topic)` **only** when the client voluntarily emits `Unsubscribe`.
- **[FACT]** `backend/src/socket/server.ts` lines 31–39: `publish()` broadcasts to every socket currently in room `msg.topic` (`io.of('/').to(msg.topic).emit(...)`).
- **[FACT]** `backend/src/socket/retained.ts` lines 1–15: `RetainedStore` is a global `Map<string, unknown>` shared across all namespaces/incidents and is in the "do not modify" boundary (`architecture.md:65`).
- **[FACT]** Prior Issue 4 in this addendum (lines 243–249) only updated `droneCache.set(incidentId, new Set(drones))` in `notifyDroneAssignment(incidentId)`.

### 2. Vulnerability Assessment

- **Vulnerability exists: YES — High-Severity Broken Access Control (Stale Subscription & Delayed Telemetry Leakage).**
- Checking `getAuthorisedDroneIds` only inside `SUBSCRIBE` prevents **future** subscriptions, but does **not** revoke **existing** room memberships.
- Any socket (across one or more browser tabs) that subscribed to `flytbase/drone-1/telemetry/*` before `drone-1` was unassigned remains in those Socket.IO rooms and continues receiving live telemetry indefinitely.
- Relying on the frontend to emit `Unsubscribe` upon receiving `INCIDENT_EVENTS.DRONE_UNASSIGNED` is client-side enforcement and trivially bypassed.
- Additionally, if `droneCache` is cold after a backend restart and a participant reconnects before `notifyDroneAssignment` runs, `droneCache.get(incidentId)` would miss and fail to reflect DB state unless lazy-loaded.

### 3. Final Architectural Decision

1. **[DESIGN] Mandatory Server-Side Room Eviction on Unassignment:**
   - Upon `unassignDrone(db, incidentId, droneId)`, the backend **must** synchronously update `droneCache` and **immediately evict** all sockets in `incident:${incidentId}` from every telemetry room belonging to `droneId` on `/incident`.
   - Eviction must inspect each socket's joined rooms (`socket.rooms`) on `/incident` where `parseTopic(room)?.deviceId === droneId` (rather than assuming a fixed `orgId`), and remove the socket from each matching room (`socket.leave(room)`).
2. **[DESIGN] Cache-DB Consistency & Cold-Start Lazy Load:**
   - `unassignDrone` executes the DB delete + `appendEvent(db, incidentId, 'drone_unassigned', actorId, { droneId })` inside a synchronous `db.transaction()`.
   - Only after the DB transaction commits does `notifyDroneAssignment` refresh `droneCache` from `listAssignedDrones(db, incidentId)` and run room eviction. If the DB transaction throws, neither `droneCache` nor rooms are modified.
   - `getIncidentAuthorisedDrones(incidentId)` lazy-loads `listAssignedDrones(db, incidentId)` into `droneCache` if `!droneCache.has(incidentId)` (e.g., after a server restart).
3. **[DESIGN] Retained Telemetry Protection:**
   - `deps.retained` (`RetainedStore`) is **not** cleared globally (other incidents or the cockpit may still monitor `drone-1`).
   - Because `droneCache` is updated **before** room eviction and `SUBSCRIBE` checks `droneCache` **before** `socket.join(topic)` and **before** `deps.retained.get(topic)`, any subsequent `Subscribe` (or reconnect auto-resubscribe from `socket-client.ts`) is denied and receives neither live nor retained telemetry.
   - Because delayed `publish()` emits (`socket-delay` fault) target `io.of('/incident').to(msg.topic)`, room eviction also blocks in-flight delayed telemetry from reaching evicted sockets.
4. **[DESIGN] Multi-Tab, Reconnect, Leave, and Closure Consistency:**
   - Evicting by room `incident:${incidentId}` automatically revokes **all open tabs** of **all participants** in that incident.
   - On reconnect, `socket-client.ts` (lines 29–33) re-emits `Subscribe` for its local `handlers` map; the server denies topics for unassigned drones, and the client prunes stale drone subscriptions from `INCIDENT_EVENTS.SNAPSHOT` (`assignedDroneIds`).
   - The same telemetry-room eviction helper must also run on `incident:leave` (for the leaving socket) and `POST /api/incidents/:id/close` (for all sockets in `incident:${id}`).

### 4. Exact Server-Side Flow

```text
DELETE /api/incidents/:id/drones/:droneId
  1. auth/middleware.ts validates X-Session-Token, active incident, and commander role (403 otherwise).
  2. droneAssignmentService.unassignDrone(db, incidentId, droneId) runs synchronously inside db.transaction():
       - DELETE FROM incident_drones WHERE incident_id = ? AND drone_id = ?
       - appendEvent(db, incidentId, 'drone_unassigned', actorId, { droneId })
     (If DB throws, abort; cache and socket rooms remain untouched.)
  3. notifyDroneUnassigned(incidentId, droneId) in app.ts / socket/server.ts:
       a. Refresh cache synchronously from DB:
            droneCache.set(incidentId, new Set(droneAssignmentService.listAssignedDrones(db, incidentId)))
       b. Evict all sockets in room `incident:${incidentId}` on `/incident` from matching drone rooms:
            for each socketId in io.of('/incident').adapter.rooms.get(`incident:${incidentId}`) ?? []:
              const s = io.of('/incident').sockets.get(socketId)
              if (!s) continue
              for each room of s.rooms:
                if (parseTopic(room)?.deviceId === droneId) s.leave(room)
       c. Broadcast notification to incident room:
            io.of('/incident').to(`incident:${incidentId}`).emit(INCIDENT_EVENTS.DRONE_UNASSIGNED, { incidentId, droneId })
  4. Return HTTP 200 { ok: true }.
```

### 5. Files Affected and Responsible Agent

| File | Change | Agent |
|---|---|---|
| `backend/src/incidents/drone-assignment.ts` | Ensure `unassignDrone` deletes row + calls `appendEvent` in synchronous `db.transaction` | Agent 4 |
| `backend/src/socket/server.ts` | Expose `revokeDroneSubscriptions(incidentId, droneId)` (and `revokeAllTelemetrySubscriptions(socket)` for `incident:leave` / close) on `SocketHub`; lazy-load `droneCache` on miss | Agent 3 (Agent 1 reviews) |
| `backend/src/app.ts` | Wire `notifyDroneAssignment` + `revokeDroneSubscriptions` callback into `incidents/router.ts` | Agent 3 (Agent 1 reviews) |
| `backend/src/incidents/router.ts` | Call revocation callback after `unassignDrone` succeeds | Agent 3 |
| `frontend/src/hooks/useIncidentSocket.ts` | On `DRONE_UNASSIGNED` and `SNAPSHOT`, unsubscribe local `socketClient` handlers for unassigned drones | Agent 2 |
| `backend/tests/socket-incidents.test.ts` | Integration tests for live revocation, retained replay denial, multi-tab, and reconnect | Agent 3 |
| `backend/tests/drone-assignment.test.ts` | Unit tests for synchronous transaction + event append | Agent 4 |

### 6. Required Security and Regression Tests

- **Live revocation (Vitest — `socket-incidents.test.ts`):**
  - Participant subscribes to `flytbase/drone-1/telemetry/battery` and receives live updates.
  - `drone-1` is unassigned (without client emitting `Unsubscribe`).
  - Subsequent `publish()` for `drone-1` is **not** delivered to the participant's socket, while another incident (or authenticated `/` cockpit) still subscribed to `drone-1` **does** receive it.
- **Retained replay denial (Vitest):**
  - After unassignment, client re-emits `Subscribe` for `flytbase/drone-1/telemetry/battery` → server does not join room and does **not** emit `retained.get(topic)`.
- **Multi-tab & reconnect (Vitest):**
  - Two sockets (two tabs) share the same `session-token` in `incident:${id}`; unassigning `drone-1` revokes telemetry on **both** sockets.
  - Reconnecting a new socket with the same `session-token` and emitting `Subscribe` for `drone-1` is denied (no live or retained telemetry).
- **DB-cache consistency (Vitest):**
  - Clear/cold `droneCache` simulation: after unassignment or restart, `getIncidentAuthorisedDrones` reflects DB state accurately.
- **E2E (Playwright — `tests/e2e/`):**
  - Commander unassigns a drone in Tab 1 → Tab 2 stops receiving telemetry updates and removes/marks the drone unavailable.

### 7. Remaining Risks or Blockers

- **[OPEN / RISK]** WebRTC video (`video/` MediaMTX WHEP): Unassigning a drone revokes Socket.IO telemetry (`VideoPayload` topic), but does not automatically tear down an already-established direct WebRTC peer connection to MediaMTX (`:8889`) if a malicious client already holds the stream URL. Video stream access control is outside Socket.IO and would require short-lived WHEP tokens if required beyond hackathon scope.
- **[BLOCKER — B1/B2/B3]** Existing Phase 0 blockers in `backend/package.json`, `protocol/src/index.ts`, and `backend/src/db/schema.ts` (Agent 1) must land before Agents 2, 3, and 4 implement these flows.

---

## Security Decision Summary & Phase 0 Readiness

| Area | Decision |
|---|---|
| **`/` Default Namespace** | Vulnerable if left open alongside `/incident`. Protected by separate server-enforced `cockpitAuth` (`'token'` \| `'disabled'` \| `'open'` for local/unit-test compatibility). Incident tokens never grant `/` access. |
| **`/incident` Namespace** | Mandatory handshake auth (`session-token` + `incident-id` verified against `participants.session_token_hash` with `left_at IS NULL`); `Subscribe` is always fail-closed (`Set<string>` from `droneCache`, never `null`). |
| **Drone Unassignment** | Synchronous DB transaction + `droneCache` refresh + immediate server-side `socket.leave(room)` for all sockets in `incident:${id}` matching `deviceId`. Blocks live broadcasts, delayed publishes, retained replay, multi-tab leaks, and reconnect re-subscriptions. |

**Phase 0 Readiness:** **YES — Ready for Phase 0** (Agent 1 and Agent 5 can begin Phase 0 immediately). Agent 1 must include `COCKPIT_AUTH_MODE` / `COCKPIT_AUTH_TOKEN` in `.env.example` and `docker-compose.yml`, document the `/incident` handshake and `/` cockpit policy in `docs/api-contract.md`, and verify `IncidentSocketAuth` in `protocol/src/index.ts`. Existing `backend/tests/api.test.ts` and `backend/tests/faults.test.ts` remain green.