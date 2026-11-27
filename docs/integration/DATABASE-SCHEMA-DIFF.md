# Database Schema Diff

Audit source: read-only Cloudflare D1 schema and migration ledger on 2026-11-27. Target domain resolves to staging, not production.

| Area | Remote staging schema | Main target | Result |
|---|---|---|---|
| `d1_migrations` | `0001_init.sql` plus legacy `0002_tech_owner_console.sql` through `0012_student_favorites.sql` | Audit baseline: main through `0041_classroom_experiments.sql`; integration adds `0042_legacy_tech_account_mappings.sql` | Divergent ledgers; same numbers do not imply same effects. Integration `0042` has not been applied remotely. |
| `users.role` | CHECK allows `STUDENT`, `TEACHER`, `ADMIN` | `TECH` required; main `0015_tech_role.sql` rebuilds table | Main TECH insert rejected by current CHECK. |
| Auth tables | `users`, `sessions`, plus legacy `tech_owners`, `tech_sessions` | unified `users`/`sessions`; legacy tables must not become auth source | Needs explicit conversion; keep legacy rows isolated. |
| P2S | `gateways`, `printers`, `printer_connection_tests`, `gateway_commands`, legacy P2S migrations present | main Gateway/services and migrations define the target | Compare fields, indexes, FKs, status rules before any DDL. |
| Models | older categories/status constraint; no main MakerWorld grade/source fields in observed DDL | main migration 0012 rebuilds `models` and inserts curated data | Potential data collision; must reconcile IDs/rows, not replay blindly. |
| Diagnostics | `app_logs` lacks `store_id` in observed DDL | main migration 0032 scopes diagnostics | Must add and backfill or safely hide legacy null-store rows. |

No online migration was applied. Main migration-list inspection reported main `0012`–`0041` pending at audit time; integration migration `0042` was added afterward and is also unapplied remotely. A direct bulk apply is explicitly unsafe because legacy migrations already created overlapping tables and fields.
