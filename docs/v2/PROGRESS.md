# V2.0 Progress

Updated: 2026-11-24 (Asia/Singapore)

## Current state

- Goal: improve effective lesson consumption via real attendance/package operations, teacher efficiency, incentives, and data-driven operational learning. See [GOAL.md](GOAL.md).
- Git branch: `feat/taiyue-v2-platform` in `/private/tmp/taiyue-v2`.
- Base: latest fetched `origin/main` at `0f0f2a8` (V1.2, PR #10).
- Current HEAD: `0f0f2a8` (`origin/main`); PR #5 integration changes are staged for the phase-0 commit. Existing original worktree `/Users/mac/Developing/taiyue-yinfang` still has prior uncommitted work untouched.

## Completed

- Fetched origin and inspected branch/PR inventory. PR #5 is open and reported conflicting; PR #2 and PR #1 are also open; PR #6–#10 are merged.
- Created isolated V2 worktree from latest main.
- Merged PR #5 into V2 and resolved conflicts by retaining main's analytics and teacher-only product boundaries while including the tech API and both retention jobs.
- Baseline before Chinese-only adjustment: `pnpm typecheck`, `pnpm test` (7 shared, 2 API), `pnpm build`, and i18n key check passed.
- Fresh local D1 successfully applied migrations `0001` through `0013` in order.
- Chinese-only UI enforcement is implemented; post-change typecheck/test/build is running.
- Gateway tests are running in an isolated `uv` environment after host Python lacked pytest.
- Initial V2 specification/state documents created; no V2 domain feature or migration claimed implemented.

## In progress

- Finish PR #5 security review; enforce Chinese-only UI and preserve current admin auth expectations.
- Complete the post-change test and gateway test runs; browser baseline remains pending.

## Not started

- Enrollment/course packages/credit ledger.
- Recurring schedules, lesson sessions, authoritative attendance and teacher classroom flow.
- Student/teacher profiles, admin follow-up, onboarding, metrics contracts, business/data flywheels.
- V2-specific end-to-end and permission tests.

## Blockers / boundaries

- Physical P2S write/start operations require onsite authorization; no such operation is part of this work.
- Production database migrations/deployment are not authorized.
- Real-user lesson-consumption outcomes require operation in the institution and cannot be proved by local tests.

## Next concrete actions

1. Commit the audited PR #5 integration and V2 baseline documentation.
2. Add course package/enrollment/credit-ledger schema and administrator API.
3. Continue scheduling, attendance, teacher classroom, profile, incentive, onboarding, and metrics loops.
