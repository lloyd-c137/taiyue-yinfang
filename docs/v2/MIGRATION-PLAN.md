# V2.0 Migration Plan

**Status: V2 migrations `0024`–`0026` applied in isolated local D1 only.** A clean local D1 applied the full sequence through `0026`. No shared or production database was changed. All implementation work uses new sequential migration files. Never edit a migration already present on main or assumed applied elsewhere.

## Sequence

1. Preserve main migrations `0001`–`0013` unchanged. Re-sequence the unpublished PR #5 migrations after them as `0014`–`0023`, because deployed V1.2 databases already recorded `0012` and `0013`; adding older numbered migrations would make upgrade ordering unsafe.
2. Add package/enrollment and immutable course-credit ledger schema as `0024` with constraints/indexes.
3. `0025` adds recurring schedules, lesson sessions, attendance snapshots/statuses, correction history, and forward-only class relationship history. Legacy membership dates remain unknown and were not backfilled.
4. `0026` adds admin follow-up records with evidence references, owner, action/result, status, and a deduplication guard while a matching item is open.
5. Add onboarding progress only with the working onboarding engine.
6. Add narrowly scoped durable event/experiment tables only where required by a working flywheel.

## Data safety

- Run migrations only against isolated local/test D1 during development.
- Back up and compare schemas/row counts before any shared-data upgrade; production migration needs separate explicit approval.
- Preserve points, print tasks, models, events, audit, user/class IDs, and history.
- Mark inferred attendance as legacy proxy; never backfill confirmed attendance or packages from point records.
- Test empty install, V1.2 fixture upgrade, idempotency/retry, foreign-key integrity, export, and restore before rollout.
- Rollback uses forward-compatible compensating migrations or restored isolated backups; do not drop history to simulate rollback.
