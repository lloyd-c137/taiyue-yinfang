# V2.0 Progress

Updated: 2026-11-24 (Asia/Singapore)

## Current state

- Goal: improve effective lesson consumption through truthful attendance/package operations, teacher efficiency, learning incentives, and data-driven operational improvement. See [GOAL.md](GOAL.md).
- Branch: `feat/taiyue-v2-platform` in isolated worktree `/private/tmp/taiyue-v2`.
- Current code HEAD: `088846a Record gateway command scope milestone`.
- Base: latest fetched `origin/main` at `0f0f2a8` (V1.2, PR #10).
- Latest pushed functional milestone: `a71ad5f Scope gateway command dispatch by store`; tenant-scoped profile/report query work is being validated.
- Draft PR: [#11](https://github.com/lloyd-c137/taiyue-yinfang/pull/11), open and draft; latest recorded state was `MERGEABLE` / `CLEAN`; no checks were reported. PR body includes profile, follow-up, event, wishlist, and incentive-analysis work.
- Original worktree `/Users/mac/Developing/taiyue-yinfang` was not modified; its pre-existing changes remain untouched.

## Completed

- Added store ownership to operational diagnostics in migration `0032`; API, gateway, StoreHub, and TECH log writes now attach the configured store, while the TECH log list, overview incidents, and technical data explorer require that store scope. Legacy diagnostics without a trustworthy store remain hidden. Tests cover tenant filter binding, safe service filters, and store persistence on log writes. A fresh isolated local D1 applied the full migration chain through `0032`; typecheck, 7 shared + 20 API tests, build, i18n check, and diff check passed. No production database was touched.
- Closed four object-scope gaps in the security audit: point reversals load only entries whose student belongs to the admin store; print-task reads and priority updates require the current store across staff routes, gateway events, and StoreHub; gateway command acknowledgements bind both command and authenticated gateway IDs; gateway revocation is restricted to the administrator's store. Admin and TECH printer reads/mutations now retain the selected store predicate through writes. Added query-contract tests for ledger, task, gateway ACK, and gateway revocation scopes. Current typecheck, 7 shared + 24 API tests, and web build pass.
- Closed a cross-store device-command dispatch gap: migration `0033` adds command ownership and backfills only commands with a single unambiguous store owner; legacy orphan or conflicting commands remain unscoped. All command enqueue paths tag their store, StoreHub claims only that store's commands, and gateway ACK/result state updates include the store. The new query-contract tests cover store-scoped pending selection and ACK. Fresh isolated D1 applied through `0033`; a SQLite backfill check covered printer, config-reload, model, conflicting, and orphan rows; typecheck, 7 shared + 25 API tests, build, i18n and diff checks pass. No production D1 or hardware was used.
- Continued the multi-tenant audit across people, profiles, tasks, follow-ups, and analytics. Wallet actor names, teacher point-history aggregation, lesson actor joins, class names, task/user/printer details, and follow-up participants now resolve only within their record's store. Shop model redemption counts and eligibility now use the selected store and time range instead of all-store totals. Three query-contract checks cover wallet history, teacher profile points, and shop redemption aggregates; full gates pass at 7 shared + 28 API tests. Cross-store browser acceptance remains untested.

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
- Added administrator-only dynamic student and teacher profile aggregation from authoritative tables. Student profiles show class history, enrollments/packages/credit ledger, attendance, points, orders, upcoming lessons, and an event timeline. Teacher profiles show current/history class relations and recorded classroom, point, and order actions without inferring teaching quality.
- Student and teacher profile API/browser flows passed with synthetic local users; teacher received 403 from the admin profile API. Evidence: `output/playwright/v2-student-profile.png` and `v2-teacher-profile.png`.
- Attendance summary uses completed lesson state, so early closure counts even before the scheduled end time; future lessons remain separate.
- Added an admin follow-up workflow from real completed-session consecutive absences and packages expiring within 30 days. Records keep trigger references, action, owner, result, next follow-up, and state; same evidence is deduplicated after resolution. The first outcome metric reports 30-day resumed attendance only after a full observation window and warns that it does not prove causality.
- Local API/browser smoke completed insight → action → waiting → resolved; teachers received 403. The metric correctly reports insufficient sample with the synthetic recent resolution. Screenshot: `output/playwright/v2-followups.png`.
- Migration `0026` applies successfully in both the synthetic profile database and a clean local D1 with the full migration chain.
- Quality gates: `pnpm typecheck`, `pnpm test` (7 shared + 10 API), `pnpm build`, `pnpm i18n:check`; Gateway pytest 38/38 (most recently run before these later API-only changes).
- Added migration `0027_domain_events.sql`, a small indexed event contract, and `domainEventStmt`. Enrollment/package and initial credits, course-ledger writes, schedule/session creation, attendance changes/closure, and follow-up creation/updates insert minimal events in their authoritative D1 batches. Payloads exclude free text; request IDs correlate multi-event requests where available. No generic event-read endpoint was added.
- Clean isolated local D1 applied the full migration chain through `0027`. Domain-event statement test, API suite, full typecheck, build, i18n check, and `git diff --check` passed; the event helper test asserts 14 bound parameters and expected identifiers/correlation/payload.
- Added `0028_student_wishlists.sql` and teacher/admin-scoped APIs to add/remove catalog favorites and select/clear one current goal. Prices and point gaps use the current catalog pricing rule and actual available wallet balance. Wishlist domain events use minimal model identifiers. The admin student profile now lists active favorites/goal and adds them to the timeline.
- Local teacher browser flow passed add favorite → select goal → clear goal → remove favorite, then add/goal again; UI showed the actual 30-point price and 30-point gap from a synthetic 0-point wallet. Admin profile timeline showed the chosen target. Screenshot `output/playwright/v2-wishlist-teacher.png`; current worker console had 0 errors. Fresh isolated D1 chain passed through `0028`.
- Admin shop analytics now counts current-period favorites, distinct students, later matching same-student/same-work redemptions within the selected window, and current active favorite/goal totals. It labels fewer than 10 selections as insufficient and explicitly says redemption is not attendance improvement or causal proof. Local browser verified synthetic values and zero console errors; screenshot `output/playwright/v2-wishlist-analytics.png`.
- Repeated close of an already completed classroom now returns its existing credit-consumption result without another completion audit/event. A synthetic local API retry returned `alreadyCompleted: true` and `ALREADY_RECORDED`; the full typecheck, shared/API tests (7 + 6), build, i18n check, and `git diff --check` passed.
- Onboarding guide v1 now provides a versioned teacher/admin drawer, resumable per-user server progress, cross-page links, skip, pause/resume, restart, and server-side verification against actual attendance, points, wishlist, redemption, course-package, schedule, and follow-up records. Local teacher/admin browser flows rendered and verified existing synthetic attendance/package evidence; teacher view also checked at 390×844. Teacher access to admin course API returned 403 and wrong-role onboarding step returned 400. Screenshots `output/playwright/v2-onboarding-teacher-390.png` and `v2-onboarding-admin.png`. Migration `0029` applied in a clean isolated D1 initialized through `0028`; UI build and all standard local gates passed.
- Added automated student object-scope checks: teacher can act on an assigned-class student, cannot act outside assigned classes, and an admin cannot cross store boundary. `pnpm test` now passes 7 shared + 10 API tests; typecheck, build, i18n, and diff checks pass.
- Found and fixed a classroom retry gap: a transient failure after marking a session complete could leave some attendance records without a durable credit decision. Migration `0030` adds one outcome per attended student/session and backfills completed sessions from the ledger. Retried closes recover missing outcomes idempotently; credit validation uses the completed-session timestamp. A synthetic D1 failure trigger reproduced 500 on the first write, then retry succeeded with exactly one consume. A no-balance session remained `NO_VALID_CREDITS` after a later package was added. See acceptance evidence and migration `0030`.
- Added administrator `/admin/analytics/lessons` metrics from completed non-legacy lessons, attendance roster snapshots, credit outcomes, and the ledger. The data center now distinguishes V2 attendance rate, attended headcount, consumption coverage, no-credit outcomes, and pending outcomes from V1.2 point-derived history; periods are 7/30/90 days, class scoped, store-timezone labeled, and definitions include numerator/denominator/exclusions. Local browser showed 10 synthetic sessions, 50% attendance, 80% credit coverage, and zero pending outcomes; teacher denial and invalid-range checks passed. Screenshot `output/playwright/v2-lesson-metrics.png`.
- Added the first teacher-efficiency measurement slice: classroom open, attendance save, completion, and failure events carry a generated flow ID and aggregate-only fields. An administrator-only 7/30/90-day endpoint reports starts, completions, flows with an observed failure, median browser duration, and average completed-flow roster size. A synthetic local event round trip returned 200 and aggregated one 42-second, six-person flow; admin browser displayed the same result and teacher access returned 403. Teacher browser at 390×844 showed the guide launcher clear of the bottom navigation; screenshot `output/playwright/v2-teacher-efficiency-mobile.png`. Typecheck, 7 shared + 11 API tests, build, i18n and diff checks passed. This is process telemetry, not teacher evaluation; UX-change comparison remains untested.
- Removed authenticator setup and MFA login as explicitly requested, keeping password authentication, account lockout, secure session cookies, expiry, audit history, and server-side role/object authorization. Migration `0031` clears stored TOTP secrets and pending setup state. A clean local migration and browser test confirmed zero pending MFA sessions/secrets and an administrator landing directly at `/a` after password login. Production was not migrated.
- Tightened R2 file authorization: proof images resolve through a same-store print task and teachers must be assigned to that task's student; issue photos and exports are admin-only and checked against the creator's store; private task artifacts are task/store checked. Gateway task uploads and reads now require a real task in the gateway's store, model writes require an existing model, and printer-upload reads still require the assigned printer and RUNNING operation. Five new API tests cover these allow/deny rules; CDN/cache integration remains untested.
- Scoped administrator audit-log reads through the current actor's store; a query-contract test checks the bound store and result cap. This excludes TECH_OWNER/system audit events from the business administrator list pending a separately scoped audit model.

## In progress

- PR #5 security audit: representative store-scoped routes, TECH_OWNER business-data denials, key file-object checks, device-command dispatch scope, and several user/profile/report joins passed query-level checks. Broader route/field authorization, WebSocket, export, cache/CDN behavior, and any remaining file object types still need complete audit and automated tests.
- Course/schedule behavior is a foundation, not complete: add broader automated database/API tests, correction workflows, legacy reconciliation, and robust package assignment rules. Credit interruption, retry, and terminal no-balance paths now have local browser/API evidence.
- Profiles aggregate current facts including wishlists but do not yet support supplemental/editable personal fields, parent contact data, pagination, or profile-specific automated API tests.
- Full automated API integration coverage for multi-write transaction rollback and role/object authorization around all new domain events remains missing; events currently have no public read route.
- Onboarding remains a small first chapter: no spotlight targets, safe practice adapter, automatic action progression, full teacher/admin lesson coverage, tutorial center, or accessibility/focus-restoration acceptance yet. Pause choice is browser-tab scoped; step progress is server-persisted.
- Finish Chinese copy and accessibility checks for device detail/command and remaining TECH pages.
- Observe CI if checks appear after later pushes; no checks were reported immediately after creating PR #11.

## Not started

- Complete onboarding chapters and isolated practice environment (only guide engine v1 slice implemented).
- Broader incentive/attendance outcome analysis, unified business metrics, experiments, operational insights, and measurable user/data/product flywheel loops.
- Full teacher/admin workflows, production/fulfillment improvements, migration import/export and rollback drills, and end-to-end scenarios A–N.
- Full viewport matrix (390×844, 768×1024, 1024×768, 1280×800, 1440×900) and human usability study.

## Blockers and boundaries

- Physical P2S write/start requires onsite authorization; no such operation was performed.
- Production deployment and production database migration are outside authorization and remain untested.
- Real user outcomes and any actual improvement in lesson consumption require operational measurement and cannot be proven locally.

## Next actions

1. Finish security route/object-scope review and automated permission tests.
2. Add automated package-ledger and schedule/attendance database/API tests, including concurrency, retry, corrections, and no-credit cases.
3. Extend profiles with appropriate editable fields and pagination; implement follow-up and core onboarding, then incentives and at least one operational insight/action/feedback loop.
4. Expand browser matrix and acceptance evidence, keep PR #11 as draft, and update it with each coherent milestone without merging or deploying.
