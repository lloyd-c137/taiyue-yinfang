# V2.0 Migration Plan

**Status: V2 migrations through `0041` applied in isolated local D1 only.** `pnpm test:v1-upgrade` builds a V1.2 baseline using migrations `0001`, `0012`, and `0013`, seeds representative legacy facts, then applies every current migration through `0041` and checks preservation, intentional V2 non-backfills, session behavior, and foreign-key integrity. The course-flow integration also initializes a clean database through `0041`. No shared or production database was changed. All implementation work uses new sequential migration files. Never edit a migration already present on main or assumed applied elsewhere.

## Sequence

1. Preserve main migrations `0001`–`0013` unchanged. Re-sequence the unpublished PR #5 migrations after them as `0014`–`0023`, because deployed V1.2 databases already recorded `0012` and `0013`; adding older numbered migrations would make upgrade ordering unsafe.
2. Add package/enrollment and immutable course-credit ledger schema as `0024` with constraints/indexes.
3. `0025` adds recurring schedules, lesson sessions, attendance snapshots/statuses, correction history, and forward-only class relationship history. Legacy membership dates remain unknown and were not backfilled.
4. `0026` adds admin follow-up records with evidence references, owner, action/result, status, and a deduplication guard while a matching item is open.
5. `0027` adds indexed, versioned domain-event records. V2 critical writes insert the event in the same D1 batch; payloads exclude free text and credentials.
6. `0028` adds teacher-mediated student wishlist/goal rows with one active goal and one active copy of each model per student.
7. `0029` adds versioned per-user onboarding progress only with the working onboarding engine.
8. `0030` adds idempotent lesson credit outcomes and reconciles already completed sessions from their authoritative ledger entries; it does not infer attendance.
9. `0031` removes authenticator state after the product's password-only authentication decision; password/session protections remain in application code.
10. `0032` scopes diagnostics to a store, `0033` adds store ownership to Gateway commands, and `0034` adds auditable completed-attendance correction state.
11. `0035` stores request fingerprints for body-bound idempotency; `0036` permits tutorial `REVIEWED` status without treating it as operational completion.
12. `0037` adds an optional administrator-managed student details row. Existing students are left blank; guardian phone is encrypted by the API with `DATA_KEY`. This migration does not fabricate enrollment, guardian-consent, or other historical facts.
13. `0038` versions behavior events without rewriting historical payloads; `0039` indexes ledger reversals; `0040` snapshots per-session attendance credit policy and backfills only the policy/outcomes needed to keep already recorded decisions stable.
14. `0041` adds an active-experiment uniqueness guard, class-level assignments, and idempotent per-lesson exposure rows for the initial classroom roster experiment.

## Data safety

- Run migrations only against isolated local/test D1 during development.
- Back up and compare schemas/row counts before any shared-data upgrade; production migration needs separate explicit approval.
- Preserve points, print tasks, models, events, audit, user/class IDs, and history.
- Mark inferred attendance as legacy proxy; never backfill confirmed attendance or packages from point records.
- Test empty install, V1.2 fixture upgrade, idempotency/retry, foreign-key integrity, export, and restore before rollout.
- Reproduce the legacy upgrade acceptance with `pnpm test:v1-upgrade`; it uses a temporary Wrangler config and isolated D1 persistence and removes that state after a passing run.
- Rollback uses forward-compatible compensating migrations or restored isolated backups; do not drop history to simulate rollback.
