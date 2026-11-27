# Authentication Consolidation

Status: PARTIAL audit; no online account migration performed in this task.

## Target

Use only main's `users` and `sessions`, `TECH` role, unified cookie/session middleware, and same-store authorization. Tech-specific APIs must use the unified actor and explicitly scope printer, Gateway, R2, logs, and records by `storeId`.

## Legacy source

The old console authenticates through `tech_owners` and `tech_sessions` in `apps/api/src/routes/tech.ts`, with an independent cookie and `TechApp.tsx` client state. This entire login mechanism is DROP. Do not transfer old sessions or give all legacy owners TECH privileges automatically.

## Required conversion rules

- Require explicit, audited account-owner and store mapping.
- Check login collisions in `users` before conversion; main account wins without password, role, or status overwrite.
- Carry no session state; revoke/ignore legacy sessions.
- Prefer forced password reset; only reuse a password hash after verified algorithm/iteration compatibility and explicit policy approval.
- Keep `tech_owners`/`tech_sessions` as isolated historical tables until a separate cleanup approval.
- Test ADMIN, TEACHER, TECH login, role gates, same-store access, cross-store rejection, and logout.

## Current blocker

The read-only remote D1 schema confirms the current `users.role` CHECK excludes TECH. Main `0015_tech_role.sql` rebuilds `users`; it cannot be applied blindly to this database because the two migration ledgers diverge. See `DATABASE-SCHEMA-DIFF.md` and `ACCOUNT-MIGRATION.md`.
