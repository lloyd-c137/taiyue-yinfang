# V2.0 Acceptance

Statuses: **IMPLEMENTED** = code exists; **PASS** = the named verification passed; **FAIL** = verification found a defect; **NOT_TESTED** = no evidence yet; **BLOCKED** = external prerequisite prevents execution.

## Initial baseline (2026-11-24)

| Check | Status | Evidence |
|---|---|---|
| Current remote main | PASS | fetched `origin/main` at `0f0f2a8`; PR #10 is merged |
| PR #5 | IMPLEMENTED / INTEGRATION IN PROGRESS | open, mergeable state CONFLICTING; head `a5732fe`; integrated into local V2 branch; security and store-scope review ongoing |
| PR #2 | NOT_INTEGRATED | open; separate duplicated Worker product, no integration selected |
| Local TypeScript typecheck | PASS | latest `pnpm typecheck` after Chinese TECH overview/data explorer edits |
| Shared/API unit tests | PASS | latest `pnpm test`: 7 shared + 17 API tests, including store-timezone/DST conversion, student object-scope, lesson/teacher-efficiency metrics, file-object authorization, and audit store scope |
| Web build | PASS | latest `pnpm build` after classroom, package, and TECH console updates |
| i18n catalog consistency | PASS | latest `pnpm i18n:check` |
| Python gateway tests | PASS | isolated `uv` environment: 38 passed after declaring scipy, networkx, and lxml |
| Fresh all-migrations D1 test | PASS | isolated local D1: `0001`, `0012`, `0013`, and `0014`–`0025` applied in order |
| V1.2-to-V2 migration test | PASS | isolated local V1.2 D1 upgraded through `0025`; no production/shared database touched |
| Local API business smoke | PASS | synthetic admin/teacher/student flow generated lesson/roster, marked attendance, consumed one credit on close, and repeated close without duplicate consumption |
| Admin scheduling browser flow | PASS | schedule rules and store timezone rendered in Chinese; `output/playwright/v2-schedule-admin.png` |
| Teacher attendance browser flow | PASS | 390×844: selected scheduled session, marked present, saved attendance, closed class; UI confirmed closed state and ledger success; `output/playwright/v2-classroom-mobile.png` |
| Course package browser flow | PASS | package creation, pause/resume and adjustment checked; `output/playwright/v2-course-packages.png` |
| TECH_OWNER isolation smoke | PASS | synthetic local session: overview omits user counts; business tables/files/models/audit endpoints denied; schema limited to technical tables; logs omit actor/context |
| TECH console Chinese copy spot-check | PASS | refreshed local browser at `/tech` shows Chinese navigation, device overview, metrics, and task trace; `/tech/data` shows Chinese filters and technical-only collections; screenshot `output/playwright/v2-tech-overview.png` |
| Admin student profile | PASS | synthetic local browser opened student record from Data Center; showed package balances, completed attendance, points, orders, upcoming lesson, and timeline; admin profile API returned 200 |
| Admin teacher profile | PASS | synthetic local browser opened teacher record from Accounts; showed current/history class relationships and recorded classroom/points/order activity; admin profile API returned 200 |
| Teacher denial of admin profiles | PASS | synthetic teacher session received 403 from student profile endpoint |
| Admin follow-up insight and closure loop | PASS | seeded only synthetic local completed-absence facts; insight API returned the explainable trigger; admin created action, moved it to WAITING, resolved with result, then created a new follow-up for a new evidence fingerprint; duplicate active insight was suppressed with 409 and teacher was denied (403); metric reports insufficient sample; browser create and resolution flows passed; `output/playwright/v2-followups.png` |
| Fresh migration chain through 0026 | PASS | isolated local D1 applied `0001`, `0012`–`0013`, and `0014`–`0026` successfully |
| Fresh migration chain through 0027 | PASS | isolated local D1 at `/tmp/taiyue-v2-clean-0027` applied the full chain; no shared/production D1 touched |
| Fresh migration chain through 0028 | PASS | isolated local D1 at `/tmp/taiyue-v2-clean-0028` applied the full chain |
| Fresh migration chain through 0030 | PASS | isolated D1 initialized through `0028` applied `0029` and `0030`; backfill and outcome table succeeded. Browser D1 used only local synthetic fixtures |
| Fresh migration chain through 0031 | PASS | isolated local D1 applied authenticator cleanup migration `0031`; query confirmed 0 pending MFA sessions and 0 stored TOTP secrets |
| Password-only admin login | PASS | local synthetic administrator completed sign-in directly to `/a` with no authenticator screen after `0031`; prior pending state was cleared and old TOTP material removed. Password rules, failed-login lockout, secure session, and role authorization remain. Production migration was not run |
| R2 file-object authorization | IMPLEMENTED / PASS (unit scope checks) | covers/fonts remain readable to signed-in staff; proof files must link to a same-store order and assigned teachers are checked against its student; issue photos and exports are admin-only and creator-store checked; private task assets are store checked. Gateway task-file reads/writes require an existing same-store task, model writes require an existing model, and printer uploads remain tied to an assigned printer plus a RUNNING upload operation. Five API tests cover allow/deny cases; end-to-end CDN/cache behavior remains NOT_TESTED |
| Administrator audit store scope | PASS (query contract) | administrator audit records are joined to their actor account and filtered by the administrator's store. Unit test verifies the store bind and 200-row limit; TECH_OWNER/system audit integration remains NOT_TESTED |
| Domain-event statement contract | PASS | API unit test checks schema version, bind count, actor/store/entity/correlation fields, and minimal payload; core course, schedule, attendance, and follow-up writes include events in their D1 batches |
| Teacher wishlist and goal browser flow | PASS | synthetic teacher in assigned class added a listed model to a student's favorites, selected and cleared the goal, removed the favorite, then repeated favorite/goal selection; real points (0) and model price (30) showed a 30-point gap. Admin profile timeline showed the chosen goal. Screenshot: `output/playwright/v2-wishlist-teacher.png`; no console errors on the current worker |
| Admin wishlist outcome observation | PASS | admin shop analytics reported 2 synthetic selections, 1 student, 0 same-student/same-work redemptions after selection, current 1 favorite/1 goal, and the insufficient-sample/correlation warning; screenshot `output/playwright/v2-wishlist-analytics.png`; browser console had 0 errors |
| Duplicate completed classroom close | PASS | repeating a close for the completed synthetic session returned the existing `ALREADY_RECORDED` credit result; the completed-session path exits before another audit or domain-event write. Typecheck, shared/API tests (7 + 10), build, i18n check, and `git diff --check` passed |
| Interrupted classroom credit retry and terminal no-credit result | PASS | local synthetic D1 trigger forced the first close to fail after session completion; after removing the trigger, retry completed exactly one CONSUME and returned the existing credit outcome. A second session with no balance recorded `NO_VALID_CREDITS`; after adding a new package, retry remained `NO_VALID_CREDITS` and did not back-charge. Final local counts: 2 CONSUMED outcomes, 1 NO_VALID_CREDITS outcome across these sessions |
| Onboarding guide v1 browser flow | PASS (initial slice only) | local admin saw 3 role-specific steps; server verified existing synthetic course-package evidence and persisted completion. Local teacher saw 4 steps and server verified existing attendance evidence at 390×844. Teacher access to admin course endpoint returned 403; wrong-role tutorial step returned 400. Screenshots: `output/playwright/v2-onboarding-admin.png`, `output/playwright/v2-onboarding-teacher-390.png`. Full coverage, isolated practice, focus restoration, and spotlight remain NOT_TESTED / NOT_IMPLEMENTED |
| Student object-scope unit tests | PASS | three tests cover teacher access within an assigned class, teacher denial outside assigned classes, and admin denial for a student outside the admin's store; teacher browser request to admin course endpoint returned 403 |
| Authoritative attendance and credit metrics | PASS | admin browser displayed 10 synthetic completed sessions, 5/10 attendance (50%), 4/5 consumed-credit outcomes (80%), 1 no-valid-credit result, and 0 pending outcomes; explicit definitions distinguish attendance and V1.2 point-proxy history. Teacher endpoint returned 403; unsupported 365-day range returned 400. Screenshot `output/playwright/v2-lesson-metrics.png` |
| Teacher classroom efficiency measurement | PASS (first measurement slice) | teacher-only classroom open/save/complete/failure events contain a random flow ID and allowlisted aggregate fields, never student IDs/names or classroom text. Synthetic local event ingestion returned 200; admin browser aggregated one completed 42-second flow with roster size 6; teacher request to this admin endpoint returned 403. Teacher page verified at 390×844 with the onboarding launcher above the bottom navigation; admin browser verified the aggregate card and launcher at 1280×800. Screenshots: `output/playwright/v2-teacher-efficiency-mobile.png`, `output/playwright/v2-teacher-efficiency-admin.png`. Duration is browser-observed, failures can be recovered, and samples under 10 are labeled insufficient; comparison after UX changes remains NOT_TESTED |
| Fresh local D1 chain through 0029 | PASS | applied additive migration `0029_onboarding_progress.sql` to an isolated D1 initialized through `0028`; separate synthetic browser D1 received only the new local table. No production or shared D1 touched |
| Full responsive matrix and broader role/permission acceptance | NOT_TESTED | 768×1024, 1024×768, 1280×800, 1440×900 and remaining object/field scopes remain |
| Production deployment / physical printer | NOT_TESTED | intentionally outside current authorization |

## Required business scenarios

See source request scenarios A–N in the initiating V2 goal. Minimum critical invariants: unique student/session attendance; no future session marked absent; atomic package credit consumption; duplicate retries do not duplicate attendance, points, ledger entries, redemption, or device commands; all corrections are auditable; teacher cannot cross class or read finance/profile/export; TECH_OWNER cannot read business profiles; local simulated printer is never reported as physical acceptance.

## Browser matrix

Check 390×844, 768×1024, 1024×768, 1280×800, 1440×900. Record role/account fixture, route, action, expected result, screenshot location, and status. Current browser evidence is local and synthetic; it does not establish field usability or production/device acceptance.
