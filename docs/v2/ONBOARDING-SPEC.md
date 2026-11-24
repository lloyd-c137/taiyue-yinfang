# V2.0 Onboarding Specification

**Status: PARTIALLY IMPLEMENTED (guide engine v1).** A role-aware, versioned drawer persists per-user step completion/skip state. Completion checks authoritative business rows. The initial chapter covers four teacher and three administrator tasks. This does not yet satisfy full V2 onboarding acceptance.

## Required behavior

- Separate teacher and administrator lessons; optional chapters, pause, resume, skip, restart, and versioned incremental guides.
- Cross-page focus/spotlight waits for real route and target readiness; tolerate responsive layouts and missing targets.
- Step completion comes from an observed business result, not merely pressing “next”.
- Current evidence checks cover teacher attendance, points, wishlist selection, and redemption records; administrator course packages, schedule rules, and follow-up records.
- Current UI provides cross-page links, manual evidence verification, skip, pause/resume, and restart. Pause state is browser-tab scoped; completion/skip state is server-persisted.
- Keyboard access, focus restoration, escape/pause behavior, reduced motion, and mobile layout.
- Persist progress by user + role + guide version and record minimal completion telemetry.

## Safe practice

Use isolated demo state and synthetic records. Practice cannot write real points, attendance, course credits, orders, print jobs, or device commands. Prefer production UI with an explicit safe adapter over a duplicate tutorial application.

## Coverage

Teacher initial chapter: attendance, points, wishlist, and redemption/handoff entry. Remaining required teacher workflows are NOT IMPLEMENTED.

Administrator initial chapter: course package, schedule, and student follow-up. Remaining required administrator workflows are NOT IMPLEMENTED.

Spotlight positioning, action-triggered auto-advance, complete chapter coverage, isolated practice, tutorial center, incremental-version migration, and full keyboard focus restoration remain NOT IMPLEMENTED.
