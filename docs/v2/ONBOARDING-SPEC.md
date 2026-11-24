# V2.0 Onboarding Specification

**Status: PARTIALLY IMPLEMENTED (guide catalog v2).** Teacher and administrator guides now contain the required 18 and 26 role-specific tasks in a shared catalog. Chapters link to current production screens. Informational steps persist as `REVIEWED`; action steps can only be `COMPLETED` after a server-side query finds the corresponding authoritative business record. Existing version 1 completion/skip rows are copied to version 2 by migration `0036`.

## Implemented

- Role-specific 18-step teacher and 26-step administrator chapter catalogs, with unique IDs and route coverage tests.
- Shared catalog drives both the React guide and API role validation.
- Chapter tabs, cross-page links, pause/resume, skip, restart, keyboard dialog behavior, focus restoration, and server-persisted progress.
- Separate operation verification and content review; operation completion requires an allowlisted role-specific evidence query. Tests reject applying a review action to an operation step, reject cross-role steps, and verify false-before/true-after evidence on real local Worker + isolated D1.
- Migration `0036` expands persisted state with `REVIEWED` and preserves v1 progress in v2. An isolated SQLite migration test covers carry-forward and new status acceptance.

## Remaining

- Guided spotlight positioning, target readiness, in-context bubbles, auto-advance after actions, and previous/next controls are NOT_IMPLEMENTED.
- Isolated practice/sandbox is NOT_IMPLEMENTED. The guide currently links to real production screens; action checks do not perform synthetic practice.
- Current route does not exist for every topic as a dedicated page; some concepts link to the nearest existing account, schedule, or production screen.
- Admin browser acceptance of all 8 v2 chapter tabs and the account/security/help chapter passed. Teacher browser acceptance of all chapters and responsive viewports remains NOT_TESTED; prior teacher browser evidence covers v1 only.
- Incremental future guide-version reconciliation beyond the explicit v1-to-v2 copy is NOT_TESTED.

## Safety and status rules

Informational content can be marked `REVIEWED`; it does not count toward the operational-action progress bar. Operational actions remain incomplete until matching same-actor business evidence exists. Skipping is recorded separately and never counted as completion. There is no student login or student tutorial.
