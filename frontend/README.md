# FlytBase Live Incident Response

A browser-based, collaborative incident response platform that enables emergency responders to coordinate operations through a shared geospatial map, real-time drone telemetry, live video feeds, messaging and incident observations.

Built as part of the FlytBase SWE/QA Hackathon assignment.

## Overview

Live Incident Response extends the existing FlytBase drone cockpit with a shared incident management workspace.

Multiple responders can join an incident, monitor assigned simulated drones, exchange messages, record observations and view incident activity in real time. The platform maintains a persistent incident history so that participants joining later can access the existing context.

The system is designed to support collaborative emergency response while handling delayed telemetry, disconnected streams and unstable network conditions.

## Key Features

### Incident Management
- Create and manage incidents.
- Invite participants through incident-specific invitation links.
- Support Commander, Responder and Observer roles.
- Join and leave active incidents.
- Close incidents and preserve read-only historical records.

### Shared Geospatial Map
- Interactive CesiumJS-based map.
- Real-time simulated drone locations.
- Participant location markers.
- Observation pins with selectable details.
- Drone flight track visualization.

### Drone Telemetry
- Assign simulated drones to incidents.
- Monitor battery, altitude, horizontal speed, attitude and flight status.
- Track telemetry freshness.
- Display LIVE, DELAYED, STALE, DISCONNECTED and UNAVAILABLE states.

### Live Video
- Browser-based simulated drone video feeds.
- MediaMTX streaming infrastructure.
- WebRTC/WHEP playback.
- Video freshness monitoring based on frame progression.

### Communication and Collaboration
- Real-time incident messaging.
- Shared observations.
- Participant visibility.
- Persistent incident event history.
- Late-joining participants can retrieve existing incident context.

### Security and Reliability
- Incident-specific session authentication.
- Separate authentication policies for cockpit and incident namespaces.
- Fail-closed drone topic authorization.
- Subscription revocation when drone assignments are removed.
- Persistent SQLite storage with WAL mode.
- Read-only incident history after closure.

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React 18, TypeScript, Vite |
| State Management | Zustand |
| Geospatial Visualization | CesiumJS |
| Backend | Node.js, Express.js, TypeScript |
| Real-time Communication | Socket.IO |
| Database | SQLite, better-sqlite3 |
| ORM | Drizzle ORM |
| Video Streaming | MediaMTX, WebRTC, WHEP |
| Containerization | Docker, Docker Compose |
| Unit Testing | Vitest |
| End-to-End Testing | Playwright |

## Architecture

The application uses a client-server architecture with separate components for incident management, drone simulation, persistence and video streaming.

```text
             React Frontend
          React + TypeScript
                   |
          REST APIs / Socket.IO
                   |
             Express Backend
                   |
        +----------+-----------+
        |          |           |
      SQLite    Simulator   Socket.IO
        |          |           |
   Incident    Telemetry   Real-time
   Persistence              Updates

        MediaMTX Video Server
                   |
              WebRTC / WHEP
                   |
             React Frontend
```

### Main Components

**Frontend:** Provides the cockpit and incident management interfaces, shared map, telemetry panels, messaging and observations.

**Backend:** Handles incident lifecycle operations, participant authentication, drone assignments, messaging, observations and event persistence.

**Database:** Stores incidents, participants, messages, observations, drone assignments and ordered incident events.

**Drone Simulator:** Supplies simulated drone telemetry for monitoring and testing.

**MediaMTX:** Handles simulated video streaming to browser clients through WebRTC/WHEP.

## Getting Started

### Prerequisites

- Docker Desktop
- Docker Compose
- Git

For local development outside Docker:
- Node.js 22 or later
- npm

### 1. Clone the repository

```bash
git clone https://github.com/YOUR_GITHUB_USERNAME/flytbase-live-incident-response.git

cd flytbase-live-incident-response
```

### 2. Configure environment variables

Copy the example environment file:

**Windows PowerShell**
```powershell
Copy-Item .env.example .env
```

**Linux / macOS**
```bash
cp .env.example .env
```

Review `.env.example` and configure the required values.

For enhanced Cesium terrain visualization, configure a valid Cesium Ion token if available. Without one, the map uses a flat ellipsoid fallback.

### 3. Start the application

```bash
docker compose up --build -d
```

Docker Compose starts the application services, including the frontend, backend, drone simulator and video infrastructure.

### 4. Access the application

| Service | URL |
|---|---|
| Cockpit | http://localhost:4010 |
| Incidents Dashboard | http://localhost:4010/incidents |
| Backend Health | http://localhost:4000/api/health |
| MediaMTX WebRTC | http://localhost:8889 |

Check service status:

```bash
docker compose ps
```

Check backend logs:

```bash
docker compose logs --tail=100 backend
```

Stop the application:

```bash
docker compose down
```

Database persistence is configured through a Docker volume.

## Testing

The project includes unit, integration, browser-based end-to-end and AI-assisted evidence evaluation tests.

### Typechecking

```bash
npm run typecheck
```

### Unit and Integration Tests

```bash
npm test
```

### AI Evaluator Tests

```bash
npx vitest run tests/ai-evaluator/evaluate.test.ts
```

### Playwright End-to-End Tests

```bash
npx playwright test
```

### Evaluate Latest Playwright Evidence

```bash
npx tsx tests/ai-evaluator/evaluate.ts tests/ai-evaluator/input/latest.json
```

The evaluator analyses generated test evidence and reports potential issues. Its findings are advisory and do not replace the authoritative Playwright test outcomes.

### Verified Test Results

| Test Suite | Result |
|---|---:|
| Workspace Typechecks | Passed |
| Unit and Integration Tests | 57 passed |
| AI Evaluator Tests | 5 passed |
| Playwright E2E Tests | 11 passed |
| Latest AI Evidence Evaluation | 0 findings |

These results reflect the verified development run at the time of submission.

## Project Structure

```text
.
├── backend/
│   ├── src/
│   │   ├── auth/
│   │   ├── db/
│   │   ├── events/
│   │   ├── incidents/
│   │   ├── messages/
│   │   ├── observations/
│   │   ├── participants/
│   │   └── socket/
│   ├── tests/
│   └── Dockerfile
│
├── frontend/
│   └── src/
│       ├── api/
│       ├── components/
│       ├── hooks/
│       ├── pages/
│       └── store/
│
├── protocol/
│   └── src/
│
├── simulator/
│
├── video/
│
├── docs/
│   └── api-contract.md
│
├── tests/
│   ├── e2e/
│   ├── fixtures/
│   ├── helpers/
│   └── ai-evaluator/
│
├── docker-compose.yml
├── playwright.config.ts
└── package.json
```

## Known Limitations

- Pixel-level browser automation of individual Cesium WebGL marker clicks is not covered by the current E2E suite.
- Direct MediaMTX WebRTC connections that are already established are outside Socket.IO subscription revocation.
- Cockpit device and control HTTP endpoints retain the original local-development trust boundary. Production multi-user deployments require appropriate operator authentication or network-level restrictions.
- Map imagery requires internet access.
- World terrain requires a valid Cesium Ion token; otherwise, a flat map fallback is used.
- Drone assignment currently does not validate the assigned drone ID against live simulator inventory.

## Scope

This implementation focuses on collaborative incident response using simulated drones.

It does not implement physical drone control, mission planning, native mobile applications or permanent organization-wide user management.

## License

Developed as part of the FlytBase SWE/QA Hackathon assignment.
