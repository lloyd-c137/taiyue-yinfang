# Taiyue V2.0 Goal

**Status: ACTIVE.** This is the continuity source for the V2.0 engineering goal. It supersedes conflicting V1 student self-service behavior, while preserving compatible V1.3 operations, points, catalog, redemption, manual printing, analytics, and the unified `TECH` role already in `main`.

## North star

Improve **effective lesson consumption** through reliable class operations, low-friction teacher workflows, humane learning incentives, actionable business insight, and dependable production delivery. Attendance and lesson consumption must represent real events. Never manufacture attendance, consume credits without a real lesson, or use punitive or anxiety-based incentives.

## Product boundaries

- Students do not log in. Teachers handle classroom operations, points, redemption, and delivery.
- Administrators manage organization, packages, schedule, complete records, operations, and production.
- `TECH` uses the unified account/session system and has the same current-store permissions as `ADMIN`, including accounts, profiles, course operations, points, catalog, analytics, exports, and printing. It also retains the technical orders and device console. The separate `TECH_OWNER` identity and console are retired.
- Keep the current React/TypeScript, Workers/Hono, D1/R2/DO, Node connector, and Python geometry/slicing stack unless evidence justifies a change.
- Do not deploy production or operate a physical printer without explicit, specific authorization.

## Long-running work loop

Audit → specify → implement → migrate → test → browser-verify → security-review → record evidence → continue. A document, build, unit test, or API endpoint alone does not complete V2.0.

## Completion gate

The full gate is recorded in [ACCEPTANCE.md](ACCEPTANCE.md). Production readiness, real-user outcomes, legal review, and physical-device acceptance remain distinct from software completion and must never be inferred from local tests.
