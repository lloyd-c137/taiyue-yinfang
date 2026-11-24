# V2.0 Data Model

**Status: partial implementation.** Migrations `0024`–`0027` add enrollments, packages, an independent append-only course-credit ledger, recurring schedules, lesson instances, attendance snapshots, correction history, forward-only class relationship history, follow-ups, and a minimal versioned domain-event table. Existing V1.2 tables remain authoritative for users, current classes, points, catalog, print tasks, audit, and product events. Legacy class relationship dates remain unknown and are not backfilled.

## Proposed entities

| Entity | Purpose / authority |
|---|---|
| `enrollments` | Dated enrollment and course-type history; unknown legacy facts stay null |
| `course_packages` | Purchased/gifted quantities, expiry, pause/close state, source enrollment, notes |
| `course_credit_ledger` | Immutable purchase, gift, consume, refund, expiry, adjustment, reversal entries |
| `schedule_rules` | Recurring class or individual schedule, effective dates, timezone |
| `lesson_sessions` | Actual lesson instances, separate from recurring rules |
| `lesson_roster` | Student, name, and class snapshot with current attendance status per lesson |
| `attendance_changes` | Append-only attendance correction history with actor and reason |
| `class_membership_history` | Class/teacher/student relationships recorded from V2 onward; V1 dates stay unknown |
| `student_followups` | Evidence, owner, action, due date, outcome, and subsequent verification |
| `student_wishlists` | Teacher-mediated active favorites and one current goal per student; removed choices remain historical rows |
| `onboarding_progress` | Role, version, lesson/step state, and observed task completion |
| `domain_events` | Only reliable cross-domain events that need durable correlation; not full event sourcing |
| `experiments` / assignments | Optional stable cohorts, exposure, primary and guardrail metrics |

## Invariants

- Course credits are derived from ledger rows, not a manually editable balance.
- One attendance record per student per lesson session; concurrent consume is conditional and idempotent.
- A real class occurrence and actual teaching status determine consumption, not points issuance.
- Point and course-credit ledgers remain independent.
- Corrections append reversal/adjustment rows with actor, reason, and original reference.
- Domain events accompany the V2 enrollment, package/credit, schedule/session, attendance, and follow-up writes in the same D1 batch; they contain identifiers, enums, and numeric facts only, with request correlation where available.
- Domain events supplement authoritative rows and audit logs; they are not a read model, analytics source of truth, or complete event-sourcing stream. No generic event API is exposed.
- Time ranges use the store timezone and store event UTC timestamps; schedule rule changes do not rewrite past sessions.
- Relationships are historically attributable at event time even after teacher/class changes.
- A lesson-session consumption reference is unique per store and student, preventing a second package from consuming the same lesson for that student.

## Legacy treatment

V1.2 daily point-ledger inference remains `LEGACY_INFERRED`/proxy in analytics. It must not be converted into confirmed attendance or a course-credit consumption row. Import and remediation require preview, duplicate checks, row-level failure reporting, and an audit trail.
