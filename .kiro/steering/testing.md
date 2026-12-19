---
inclusion: auto
name: testing
description: Use when implementing, modifying or debugging tests and QA.
---

# Testing

## Philosophy

Tests verify user-visible behaviour, not implementation details. A test that passes while the product is broken is worthless. A test that fails without a reproducible reason is noise.

## Unit and integration tests — Vitest

- Test files live next to source (`*.test.ts`) or in `backend/tests/`.
- Use the existing factory pattern: `createApp(opts)` in backend tests, Zustand store reset in frontend tests.
- Do not mock the SQLite database in integration tests — use an in-memory or temp-file DB.
- The event sequencing concurrency test must call `appendEvent` 50 times synchronously and assert all `seq` values are distinct and monotonically increasing.
- Existing tests in `api.test.ts` and `faults.test.ts` must remain green after every change to `server.ts` or `app.ts`.

## End-to-end tests — Playwright

- Target `http://localhost:4010`. Run against a live `docker compose up --build` stack.
- Use `data-testid` attributes from `frontend/src/testids.ts` as selectors. Do not select by CSS class or position.
- Each E2E test must be independent: create its own incident via the API, clean up after itself.
- Multi-user scenarios use multiple browser contexts within the same test (Playwright supports this natively).

## Required coverage areas

| Area | What to verify |
|---|---|
| Incident lifecycle | Create → join (second tab) → both see each other → close → history readable |
| Messaging | Group message delivered to all participants; DM visible only to sender and recipient |
| Telemetry freshness | LIVE under normal conditions; DELAYED with `socket-delay` fault; STALE/DISCONNECTED with `socket-drop` 100% |
| Video freshness | LIVE with playing stream; STALE/DISCONNECTED after `video-freeze`; UNAVAILABLE when stream stopped |
| Persistence | Page reload restores messages, observations, and event timeline from DB |
| Access control | Non-participant cannot read messages (403); closed incident rejects writes |
| Multi-user sync | Drone command in tab 1 updates flight status in tab 2 within 1 s |
| Network recovery | `socket-refuse` fault → reconnect → incident room rejoined → state restored |

## Fault injection testing

Use the existing fault API (`POST /api/control/fault`) to inject conditions. Do not modify the simulator or backend to create artificial test states.

## Freshness state assertions

For each state transition test, assert the exact label text (`live`, `delayed`, `stale`, `disconnected`, `unavailable`) on the relevant UI element using its `data-testid`. Allow a tolerance window of `threshold + 2000 ms` before asserting a transition has occurred.

## AI evaluator

- The Playwright reporter emits a structured JSON file per run (test name, assertion, actual value, screenshot path, console errors, network log).
- The AI evaluator reads this file, clusters failures by feature area, suggests root causes, and produces a markdown bug report.
- The AI evaluator does not decide pass/fail — deterministic assertions do. The AI interprets evidence only.
- The evaluator must not require knowledge of which fault was injected.
