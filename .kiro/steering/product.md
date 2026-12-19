---
inclusion: always
---

# Product

Browser-based Live Incident Response platform for emergency-response teams.

## Core capabilities

- **Incidents** — create, join via shareable invite link, leave, and close. No complex account onboarding.
- **Participants** — display-name identity per incident; session token stored in localStorage.
- **Shared map** — live Cesium map showing drones, participant locations, and observation pins.
- **Drone monitoring** — telemetry panel and WebRTC video feed per assigned drone.
- **Messaging** — group chat and direct messages within an incident room.
- **Observations** — location-linked notes that any participant can create.
- **Persistent history** — messages, observations, and event timeline survive page reloads and are readable after closure.
- **Read-only closed incidents** — history accessible to past participants; no further writes.

## Freshness states

Every data stream (telemetry field, video, participant presence) must display exactly one of:

| State | Meaning |
|---|---|
| **LIVE** | Data is current and actively updating |
| **DELAYED** | Data is arriving but behind schedule |
| **STALE** | Data has not updated for several seconds |
| **DISCONNECTED** | Source was recently reachable but is not now |
| **UNAVAILABLE** | Source has never been seen or has been removed |

## Simulator

Reuse the provided drone simulator unchanged. No real drone hardware, no flight control, no external drone APIs.
