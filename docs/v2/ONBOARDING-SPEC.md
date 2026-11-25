# V2.0 Onboarding Specification

**Status: PARTIALLY IMPLEMENTED (catalog, evidence verification, guided spotlight, and teacher classroom practice slice).** Teacher and administrator guides contain the required 18 and 26 role-specific tasks in a shared catalog. Stable page targets position an in-context bubble, dim the rest of the screen, and allow real page controls to remain usable. Cross-page navigation stays open while the target loads; missing targets keep the page usable and never mark a step complete. Informational steps persist as `REVIEWED`; successful matching business operations trigger a server-side evidence check before action steps can be `COMPLETED`. Existing version 1 completion/skip rows are copied to version 2 by migration `0036`.

## Implemented

- Role-specific 18-step teacher and 26-step administrator chapter catalogs, with unique IDs and route coverage tests.
- Shared catalog drives both the React guide and API role validation.
- Chapter tabs, cross-page links, pause/resume, skip, restart, keyboard dialog behavior, focus restoration, and server-persisted progress.
- Separate operation verification and content review; operation completion requires an allowlisted role-specific evidence query. Successful API writes are mapped by role, method, path, and result to matching guide steps, then asynchronously verified by the server; progress refreshes on success and manual verification remains available if this follow-up fails. Tests reject applying a review action to an operation step, reject cross-role steps, and verify false-before/true-after evidence on real local Worker + isolated D1. A local browser verified that saving admin settings advanced the matching step from 1/16 to 2/16.
- Migration `0036` expands persisted state with `REVIEWED` and preserves v1 progress in v2. An isolated SQLite migration test covers carry-forward and new status acceptance.
- Spotlight engine with MutationObserver readiness, resize/scroll repositioning, responsive bubble placement, prior/next navigation, in-context cross-page links, missing-target wait guidance, and keyboard escape/focus behavior. Selecting or viewing a step is not counted as completion. Browser PASS on synthetic local Worker/D1 at desktop and 390×844: administrator settings/people target, teacher class schedule target, and teacher attendance target; zero browser console errors. Screenshots are `v2-onboarding-spotlight-admin-desktop.png`, `v2-onboarding-spotlight-admin-390.png`, `v2-onboarding-spotlight-admin-people.png`, `v2-onboarding-spotlight-admin-people-390.png`, `v2-onboarding-spotlight-teacher-classroom-390.png`, and `v2-onboarding-spotlight-teacher-attendance-390.png` under `output/playwright/`.
- Guide catalog anchors every step to a target token; test verifies all 44 tokens are syntactically valid. The complete DOM mapping for every role/step is not yet browser-tested.
- Teacher attendance onboarding links to a same-page practice classroom that reuses the production classroom component with a synthetic three-student roster. In `/practice/`, the web API adapter permits only the synthetic session read, attendance save, and close; every other API call fails closed except authenticated `/auth/me`. Realtime and behavior telemetry are suppressed. Refresh resets the in-memory scenario. Local Worker/D1 browser acceptance completed mixed attendance, save, close, and replay; browser network inspection showed no classroom/event write requests, and six authoritative D1 table counts remained zero before and after. Screenshot: `output/playwright/v2-onboarding-practice-teacher.png`.

## Remaining

- Complete role/step target coverage and automated target-wait behavior remain NOT_TESTED. The guide automatically opens the chapter containing the next unverified action.
- Broader isolated practice is NOT_IMPLEMENTED: only teacher classroom attendance has a practice slice. Other teacher workflows and all administrator practice flows are not yet available. The guide's real-operation evidence checks remain separate and do not treat practice as completion.
- Current route does not exist for every topic as a dedicated page; some concepts link to the nearest existing account, schedule, or production screen.
- Admin browser acceptance of all 8 v2 chapter tabs and account/security/help remains PASS from prior local acceptance. Teacher browser acceptance of every chapter remains NOT_TESTED. Responsive spotlight smoke passed at 390×844 for admin and teacher; the full 390×844, 768×1024, 1024×768, 1280×800, and 1440×900 matrix remains NOT_TESTED.
- Incremental future guide-version reconciliation beyond the explicit v1-to-v2 copy is NOT_TESTED.

## Safety and status rules

Informational content can be marked `REVIEWED`; it does not count toward the operational-action progress bar. Operational actions remain incomplete until matching same-actor business evidence exists. Skipping is recorded separately and never counted as completion. There is no student login or student tutorial.
