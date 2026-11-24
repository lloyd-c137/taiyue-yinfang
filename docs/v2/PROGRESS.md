# V2.0 Progress

Updated: 2026-11-24 (Asia/Singapore)

## Current state

- Goal: improve effective lesson consumption via real attendance/package operations, teacher efficiency, incentives, and data-driven operational learning. See [GOAL.md](GOAL.md).
- Git branch: `feat/taiyue-v2-platform` in `/private/tmp/taiyue-v2`.
- Base: latest fetched `origin/main` at `0f0f2a8` (V1.2, PR #10).
- Current HEAD: `85c58aa` phase-0 integration commit on `feat/taiyue-v2-platform`; current verified milestone remains uncommitted pending final review. Existing original worktree `/Users/mac/Developing/taiyue-yinfang` still has prior uncommitted work untouched.

## Completed

- Fetched origin and inspected branch/PR inventory. PR #5 is open and reported conflicting; PR #2 and PR #1 are also open; PR #6–#10 are merged.
- Created isolated V2 worktree from latest main.
- Merged PR #5 into V2 and resolved conflicts by retaining main's analytics and teacher-only product boundaries while including the tech API and both retention jobs.
- `pnpm typecheck`, `pnpm test` (7 shared, 5 API), `pnpm build`, and `pnpm i18n:check` pass after the current course/schedule/classroom, TECH security, and Chinese UI changes.
- Gateway tests: 38 passed in isolated `uv` environment after declaring `scipy`, `networkx`, and `lxml` dependencies.
- Re-sequenced PR #5 unpublished migrations after main's releases (`0014`–`0023`); clean D1 install and simulated V1.2 upgrade both applied through `0025` successfully. No shared/production D1 was used.
- Phase-0 integration and V2 continuity documents committed as `85c58aa`.
- Language controls are removed. Admin, teacher, and the TECH overview/data explorer surfaces edited in this milestone use Chinese; some technical device routes still need a full copy/accessibility review.
- Phase-0 integration and V2 continuity documents committed as `85c58aa`.
- Isolated browser evidence: course package create/pause/resume/adjust; admin schedule rules and timezone; teacher 390×844 classroom attendance save and close. Screenshots under `output/playwright/`.
- Synthetic API smoke: administrator creates class/package/schedule, generates a roster; teacher records attendance and closes class; exactly one credit consumed and retry does not double consume. Partial refund/reversal and over-refund guard also passed local DB smoke.
- Synthetic TECH_OWNER API smoke confirms business profile, finance, audit, model, and file data endpoints are unavailable; schema is limited to technical collections; overview/log responses exclude user counts and actor context.

## In progress

- Continue PR #5 security review: representative store scoping and TECH_OWNER denial smoke passed; complete object/field, WebSocket, export, cache, and file-access audit remains.
- V2 domain implementation is partial: course package/ledger and scheduling/attendance/close-consume foundation implemented; broader correction paths, package API tests, exception handling, and legacy reconciliation remain.
- TECH navigation is Chinese; device detail/command and unconfigured routes still have English text needing localization review.

## Not started

- Dynamic student/teacher profiles, admin follow-up, onboarding, unified business metrics, incentives/wishlists, and business-data flywheels.
- Complete production/fulfillment improvements, broader migration import/export and rollback drills, and end-to-end regression suite.
- Full responsive matrix and human usability validation.
- Draft PR and CI observation after milestone commits.
- Class membership history records V2 account assignments; legacy membership start dates are unknown and were not reconstructed.
- TECH_OWNER data explorer and device routes are being restricted to store-scoped technical/device fields; denial tests and complete route audit remain.
- Student/teacher profiles, admin follow-up, onboarding, unified metrics, and operational flywheels are not started.
- Student/teacher profiles, admin follow-up, onboarding, metrics contracts, business/data flywheels.
- V2-specific end-to-end and permission tests.

## Blockers / boundaries

- Physical P2S write/start operations require onsite authorization; no such operation is part of this work.
- Production database migrations/deployment are not authorized.
- Real-user lesson-consumption outcomes require operation in the institution and cannot be proved by local tests.

## Next concrete actions

1. Complete TECH route/object scope and authorization tests; inspect local browser after Chinese TECH edits.
2. Add automated course ledger/schedule integration tests and exercise correction, missing credit, refunds, and retries.
3. Continue profiles, follow-up, onboarding, incentives, metrics, production/fulfillment, and measurable flywheel loops.
4. Extend browser viewport matrix and record exact acceptance evidence; then commit and open/update a Draft PR when the next coherent milestone is ready.
