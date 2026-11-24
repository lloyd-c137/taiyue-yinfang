# V2.0 Progress

Updated: 2026-11-24 (Asia/Singapore)

## Current state

- Goal: improve effective lesson consumption through truthful attendance/package operations, teacher efficiency, learning incentives, and data-driven operational improvement. See [GOAL.md](GOAL.md).
- Branch: `feat/taiyue-v2-platform` in isolated worktree `/private/tmp/taiyue-v2`.
- Base: latest fetched `origin/main` at `0f0f2a8` (V1.2, PR #10).
- Latest code milestone: `9ff6cfc Build V2 course and attendance foundation`.
- Branch head: `373de29 Record V2 course attendance milestone`.
- Draft PR: [#11](https://github.com/lloyd-c137/taiyue-yinfang/pull/11), open and reported mergeable against `main`; GitHub reports no checks for this branch yet.
- Original worktree `/Users/mac/Developing/taiyue-yinfang` was not modified; its pre-existing changes remain untouched.

## Completed

- Audited remote branches and PRs. PR #5 remains open/conflicting and its code is integrated for review; PR #1 and #2 remain separate; PR #6–#10 are merged.
- Created isolated V2 branch and recorded durable product, architecture, migration, data, acceptance, and progress documents.
- Re-sequenced PR #5's unpublished migrations to `0014`–`0023`; added course/credit `0024` and scheduling/attendance `0025`.
- Clean local D1 initialization and simulated V1.2-to-V2 upgrade both applied migrations through `0025`. No shared or production D1 was modified.
- Added admin enrollment/course package APIs and UI, immutable credit ledger, idempotent consumption, refund cap and reversal, package pause/status, and audit history.
- Added store-timezone weekly schedule generation, roster snapshots, teacher today's sessions, attendance correction history, and classroom close with idempotent credit consumption for PRESENT/MAKEUP only.
- Added teacher classroom UI and admin schedule/package pages.
- Restricted TECH_OWNER schema/data routes to technical collections and added store-scoped device access; representative business-data denials passed synthetic API smoke.
- Removed the visible language selector and localized the TECH navigation, overview, and data explorer surfaces touched in this milestone.
- Local browser acceptance: course package create/pause/resume/adjust; admin schedule and timezone; teacher attendance save/close at 390×844; TECH overview/data copy. Evidence: `output/playwright/*.png`.
- Synthetic local API smoke: schedule and roster creation, teacher attendance, one credit consumed, duplicate close did not double consume; refund/reversal and over-refund guard passed.
- Quality gates: `pnpm typecheck`, `pnpm test` (7 shared + 5 API), `pnpm build`, `pnpm i18n:check`; Gateway pytest 38/38.

## In progress

- PR #5 security audit: store-scoped representative routes and TECH_OWNER business-data denials passed. Object/field access, WebSocket, export, cache, and file access still need complete audit and automated tests.
- Course/schedule behavior is a foundation, not complete: add automated database/API tests, corrections, exception paths, legacy reconciliation, and robust package assignment rules.
- Finish Chinese copy and accessibility checks for device detail/command and remaining TECH pages.
- Observe CI if checks appear after later pushes; no checks were reported immediately after creating PR #11.

## Not started

- Dynamic student/teacher profiles, follow-up workflows, onboarding engine and isolated practice environment.
- Wishlists/incentives, unified business metrics, experiments, operational insights, and measurable user/data/product flywheel loops.
- Full teacher/admin workflows, production/fulfillment improvements, migration import/export and rollback drills, and end-to-end scenarios A–N.
- Full viewport matrix (390×844, 768×1024, 1024×768, 1280×800, 1440×900) and human usability study.

## Blockers and boundaries

- Physical P2S write/start requires onsite authorization; no such operation was performed.
- Production deployment and production database migration are outside authorization and remain untested.
- Real user outcomes and any actual improvement in lesson consumption require operational measurement and cannot be proven locally.

## Next actions

1. Finish security route/object-scope review and automated permission tests.
2. Add automated package-ledger and schedule/attendance database/API tests, including concurrency, retry, corrections, and no-credit cases.
3. Implement profile/follow-up and core onboarding, then incentives and at least one real operational insight/action/feedback loop.
4. Expand browser matrix and acceptance evidence, keep PR #11 as draft, and update it with each coherent milestone without merging or deploying.
