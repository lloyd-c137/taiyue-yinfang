# V2.0 Migration Plan

**Status: V2 migrations through `0037` applied in isolated local D1 only.** The course-flow integration initializes a clean database and applies every checked-in migration through `0037`. No shared or production database was changed. All implementation work uses new sequential migration files. Never edit a migration already present on main or assumed applied elsewhere.

## Sequence

1. Preserve main migrations `0001`–`0013` unchanged. Re-sequence the unpublished PR #5 migrations after them as `0014`–`0023`, because deployed V1.2 databases already recorded `0012` and `0013`; adding older numbered migrations would make upgrade ordering unsafe.
2. Add package/enrollment and immutable course-credit ledger schema as `0024` with constraints/indexes.
3. `0025` adds recurring schedules, lesson sessions, attendance snapshots/statuses, correction history, and forward-only class relationship history. Legacy membership dates remain unknown and were not backfilled.
4. `0026` adds admin follow-up records with evidence references, owner, action/result, status, and a deduplication guard while a matching item is open.
5. `0027` adds indexed, versioned domain-event records. V2 critical writes insert the event in the same D1 batch; payloads exclude free text and credentials.
6. `0028` adds teacher-mediated student wishlist/goal rows with one active goal and one active copy of each model per student.
7. Add onboarding progress only with the working onboarding engine.
8. Add experiment tables only when an actual experiment flow is ready.
9. `0037` adds an optional administrator-managed student details row. Existing students are left blank; guardian phone is encrypted by the API with `DATA_KEY`. This migration does not fabricate enrollment, guardian-consent, or other historical facts.

## Data safety

- Run migrations only against isolated local/test D1 during development.
- Back up and compare schemas/row counts before any shared-data upgrade; production migration needs separate explicit approval.
- Preserve points, print tasks, models, events, audit, user/class IDs, and history.
- Mark inferred attendance as legacy proxy; never backfill confirmed attendance or packages from point records.
- Test empty install, V1.2 fixture upgrade, idempotency/retry, foreign-key integrity, export, and restore before rollout.
- Rollback uses forward-compatible compensating migrations or restored isolated backups; do not drop history to simulate rollback.
