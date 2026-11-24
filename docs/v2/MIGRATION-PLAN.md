# V2.0 Migration Plan

**Status: no V2 migration applied.** All implementation work uses new sequential migration files. Never edit a migration already present on main or assumed applied elsewhere.

## Sequence

1. Integrate/audit PR #5 migrations `0002`–`0011` ahead of current main's `0012` teacher-only and `0013` analytics. Verify a fresh database applies the full ordered chain.
2. Add package/enrollment and immutable course-credit ledger schema with constraints/indexes.
3. Add recurring schedules, lesson sessions, attendance snapshots/statuses, and historical relationship attribution.
4. Add follow-up and onboarding progress only when their domain paths are implemented.
5. Add narrowly scoped durable event/experiment tables only where required by a working flywheel.

## Data safety

- Run migrations only against isolated local/test D1 during development.
- Back up and compare schemas/row counts before any shared-data upgrade; production migration needs separate explicit approval.
- Preserve points, print tasks, models, events, audit, user/class IDs, and history.
- Mark inferred attendance as legacy proxy; never backfill confirmed attendance or packages from point records.
- Test empty install, V1.2 fixture upgrade, idempotency/retry, foreign-key integrity, export, and restore before rollout.
- Rollback uses forward-compatible compensating migrations or restored isolated backups; do not drop history to simulate rollback.
