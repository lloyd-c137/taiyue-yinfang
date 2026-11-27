# Taiyue Unified Platform Consolidation

Status: ACTIVE. Authority: latest fetched `origin/main`; current baseline `042ea912da5eea53c000559263a12d3b9a04a5fe`.

## Objective

Consolidate the legacy `feat/tech-console-ui` work into the unified V1.3/V2.0 platform only where useful capabilities are missing. Keep unified `users`/`sessions`, TECH same-store ADMIN permissions, current order and points rules, and current domain services authoritative. Do not merge the old branch wholesale or restore `TECH_OWNER`, its login UI, cookie, session store, or unrestricted data explorer.

## Guardrails

- Preserve every pre-existing dirty worktree and untracked file; audit but do not copy by default.
- Use `integration/unified-platform` in an isolated worktree.
- Read-only audit of Cloudflare state only in this phase. Do not migrate online D1, create/modify online accounts, or switch the Worker.
- Test migration and account conversion in isolated databases built from the actual legacy migration chain.
- Preserve order, points, refund, PRINT_READY, real-telemetry, store-scope, CSRF, idempotency, and file-access rules from main.
- Do not claim hardware or production acceptance without authorized real-device evidence.

## Deliverables

The integration matrix, auth/account rules, capability map, schema diff, compatibility migration and tests, security and deployment reports, progress record, and final status report live in this directory. Final publication target is a pushed integration branch and Draft PR; do not merge `main`.
