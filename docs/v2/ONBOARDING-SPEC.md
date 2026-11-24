# V2.0 Onboarding Specification

**Status: not implemented.** Build one versioned, resumable guide engine only after the underlying teacher/admin flows have stable selectors and completion evidence.

## Required behavior

- Separate teacher and administrator lessons; optional chapters, pause, resume, skip, restart, and versioned incremental guides.
- Cross-page focus/spotlight waits for real route and target readiness; tolerate responsive layouts and missing targets.
- Step completion comes from an observed business result, not merely pressing “next”.
- Keyboard access, focus restoration, escape/pause behavior, reduced motion, and mobile layout.
- Persist progress by user + role + guide version and record minimal completion telemetry.

## Safe practice

Use isolated demo state and synthetic records. Practice cannot write real points, attendance, course credits, orders, print jobs, or device commands. Prefer production UI with an explicit safe adapter over a duplicate tutorial application.

## Coverage

Teacher: workbench, class/lesson, roster, attendance, points, correction, catalog, wishlist, assisted redemption, production status, cancellation issue, handoff, help.

Administrator: setup, accounts/classes, schedules, enrollment/packages, credit corrections, profiles, points, catalog/pricing, production, analytics, follow-up, exports, permissions/security, help.
