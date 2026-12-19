---
inclusion: always
---

# Coding Rules

## Before writing any code

1. Read the existing file you are about to change. Do not assume its contents.
2. Check `protocol/src/index.ts` for shared types before defining new ones locally.
3. Check `frontend/src/testids.ts` before adding `data-testid` attributes.
4. Check the file ownership matrix in `docs/api-contract.md` — do not edit a file owned by another agent.

## TypeScript

- `strict: true` is in force. No `any`, no non-null assertions without a comment explaining why.
- All new types shared between services go in `protocol/src/index.ts` only. Services never import each other.
- Build with `npm run typecheck` before marking a task complete.

## Dependencies

- Do not add packages without an explicit requirement. Check whether an existing dependency already covers the need.
- Do not add a second HTTP client, state manager, ORM, or test runner alongside the existing ones.
- Do not introduce a new Docker service.

## Code style

- Follow the patterns in the file you are editing: naming conventions, error handling, module structure.
- Keep new modules small and single-purpose, matching the existing `service.ts` / `router.ts` split.
- Extend existing components and hooks by addition; do not refactor unrelated code in the same commit.
- No speculative refactors, dead code cleanup, or style changes unrelated to the task.

## Server-side rules

- Validate every request body before acting on it (type check, enum membership, presence of required fields).
- Enforce authorisation in `auth/middleware.ts` — never inline token validation in route handlers.
- Persist before broadcasting: write to DB first, then emit the socket event.
- `appendEvent` is synchronous; call it without `await` and do not introduce async gaps before the INSERT.

## Shared interfaces

- `DroneAssignmentService` and `INCIDENT_EVENTS` are defined in `protocol/src/index.ts` by Agent 1. Do not redefine them locally.
- The `SocketDeps.getAuthorisedDroneIds` callback is the only approved extension point for the Subscribe handler.

## Completing a task

Report:
- Files created or modified (paths).
- Tests added or updated.
- Any unresolved issues or open questions.
- Whether `npm run typecheck && npm test` passes.
