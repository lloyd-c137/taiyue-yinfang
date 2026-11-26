# V2.0 Data Model

**Status: partial implementation.** Migrations `0024`–`0038` add enrollments, packages, an independent append-only course-credit ledger, recurring schedules, lesson instances, attendance snapshots, correction history, forward-only class relationship history, follow-ups, domain events, teacher-mediated wishlists, onboarding progress, durable per-student lesson-credit outcomes, optional administrator-only student contact details, and schema versioning for minimized product events. Migration `0041` adds class-level experiment definitions and stable assignments plus per-lesson teacher exposure records. Existing V1.2 tables remain authoritative for users, current classes, points, catalog, print tasks, audit, and product events. Legacy class relationship dates remain unknown and are not backfilled.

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
| `followup_records` | Evidence, owner, action, due date, outcome, and subsequent verification |
| `student_wishlists` | Teacher-mediated active favorites and one current goal per student; removed choices remain historical rows |
| `student_profile_details` | Optional student grade and guardian contact details; guardian phone is encrypted at rest and this table is readable only through administrator profile routes |
| `onboarding_progress` | Role, version, lesson/step state, and observed task completion |
| `lesson_credit_outcomes` | One durable consumed/no-valid-credit decision per attended student and completed lesson; retries recover unfinished decisions and migration backfills prior completed sessions |
| `settings` + `lesson_sessions.credit_policy_json` | Admin-configured future billing for MAKEUP, EXCUSED, and ABSENT. Every completed lesson stores the policy used; `lesson_credit_outcomes` records `NOT_ATTENDED` when that snapshot does not bill the roster status |
| `admin/analytics/lessons` | Recomputable attendance and credit-coverage metrics from sessions, roster snapshots, outcomes, and ledger; never inferred from points |
| `domain_events` | Only reliable cross-domain events that need durable correlation; not full event sourcing |
| `events` | Product behavior evidence with per-version property allowlists; no new student identifiers or client timestamps |
| `experiments`, `experiment_assignments`, `experiment_exposures` | Store-scoped experiment configuration, stable class cohorts, idempotent per-lesson teacher exposure; results are derived from versioned operation events and authoritative lesson/attendance/credit rows |

## Invariants

- Course credits are derived from ledger rows, not a manually editable balance.
- One attendance record per student per lesson session; concurrent consume is conditional and idempotent.
- One terminal course-credit decision per roster member/session; interrupted writes retry, and saved `NO_VALID_CREDITS`/`NOT_ATTENDED` decisions prevent later packages or policy changes from triggering a back-charge.
- Actual PRESENT attendance always consumes one course credit. The store policy can enable or disable one-credit consumption for MAKEUP, EXCUSED, and ABSENT; the selected policy is stored on lesson close and attendance corrections use that snapshot. Policy changes apply only to future lesson closes.
- A real class occurrence and actual teaching status determine consumption, not points issuance.
- Point and course-credit ledgers remain independent.
- Corrections append reversal/adjustment rows with actor, reason, and original reference.
- Domain events accompany the V2 enrollment, package/credit, schedule/session, attendance, and follow-up writes in the same D1 batch; they contain identifiers, enums, and numeric facts only, with request correlation where available.
- Domain events supplement authoritative rows and audit logs; they are not a read model, analytics source of truth, or complete event-sourcing stream. No generic event API is exposed.
- Product behavior events store schema version 1 or 2; V2 server-side parsing drops unknown properties, student IDs, and client timestamps, and omits contact-like search terms. Event metrics remain supplementary to authoritative business rows.
- Time ranges use the store timezone and store event UTC timestamps; schedule rule changes do not rewrite past sessions.
- Relationships are historically attributable at event time even after teacher/class changes.
- A lesson-session consumption reference is unique per store and student, preventing a second package from consuming the same lesson for that student.

## Legacy treatment

V1.2 daily point-ledger inference remains `LEGACY_INFERRED`/proxy in analytics. It must not be converted into confirmed attendance or a course-credit consumption row. Import and remediation require preview, duplicate checks, row-level failure reporting, and an audit trail.
