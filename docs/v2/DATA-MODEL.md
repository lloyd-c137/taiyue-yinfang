# V2.0 Data Model

**Status: target model; migrations not yet implemented.** Existing V1.2 tables remain the source of truth for users, classes, class membership, points, catalog, print tasks, audit, and product events.

## Proposed entities

| Entity | Purpose / authority |
|---|---|
| `enrollments` | Dated enrollment and course-type history; unknown legacy facts stay null |
| `course_packages` | Purchased/gifted quantities, expiry, pause/close state, source enrollment, notes |
| `course_credit_ledger` | Immutable purchase, gift, consume, refund, expiry, adjustment, reversal entries |
| `schedule_rules` | Recurring class or individual schedule, effective dates, timezone |
| `lesson_sessions` | Actual lesson instances, separate from recurring rules |
| `attendance_records` | Student roster snapshot and real attendance status per lesson; unique session/student |
| `student_followups` | Evidence, owner, action, due date, outcome, and subsequent verification |
| `onboarding_progress` | Role, version, lesson/step state, and observed task completion |
| `domain_events` | Only reliable cross-domain events that need durable correlation; not full event sourcing |
| `experiments` / assignments | Optional stable cohorts, exposure, primary and guardrail metrics |

## Invariants

- Course credits are derived from ledger rows, not a manually editable balance.
- One attendance record per student per lesson session; concurrent consume is conditional and idempotent.
- A real class occurrence and actual teaching status determine consumption, not points issuance.
- Point and course-credit ledgers remain independent.
- Corrections append reversal/adjustment rows with actor, reason, and original reference.
- Time ranges use the store timezone and store event UTC timestamps; schedule rule changes do not rewrite past sessions.
- Relationships are historically attributable at event time even after teacher/class changes.

## Legacy treatment

V1.2 daily point-ledger inference remains `LEGACY_INFERRED`/proxy in analytics. It must not be converted into confirmed attendance or a course-credit consumption row. Import and remediation require preview, duplicate checks, row-level failure reporting, and an audit trail.
