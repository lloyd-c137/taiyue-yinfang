# Deployment Runbook

Status: NOT READY. This document is not authorization to deploy or migrate data.

## Current route

`https://taiyue.lloydev.site` is bound to Worker `taiyue-api-staging` and D1 `taiyue-staging`; health reports `env=staging`. The production D1 ID in main is a placeholder. Current active Worker version is the prior legacy deployment `f78cdce8-d133-4f8c-9428-e948b962baa5`.

## Preconditions for a future staging rehearsal

- Package the passing local D1 table-detach/restore and duplicate-DDL allowlist into a versioned one-time bridge; test the exact schema fingerprint and every transformation against a protected copy of the intended target.
- Reconcile the actual Cloudflare migration ledger and exercise interrupted-run recovery before any staging or production write.
- Confirm exact Worker bindings, secrets, R2 keys, DO compatibility, and migration ledger.
- Convert only explicitly authorized accounts using the unified user service.
- Verify database constraints and application smoke flows before switching traffic.
- Keep Worker rollback and D1 recovery steps separate; Worker rollback does not revert D1.

## Read-only bridge preflight

The review-only bundle generator requires two Wrangler JSON exports made with `SELECT` statements only: `sqlite_master` (`type,name,tbl_name,sql`) and `d1_migrations` (`name`). For example, save the output of `wrangler d1 execute taiyue-staging --remote --command "SELECT type,name,tbl_name,sql FROM sqlite_master WHERE type IN ('table','index','trigger') ORDER BY type,name" --json` and the corresponding migration-ledger query. Then run `python3 scripts/prepare-legacy-tech-bridge.py --schema-json <schema.json> --ledger-json <ledger.json> --output-dir <new-review-directory>`. It refuses schema/ledger drift and never executes the generated files. A passing preflight does not authorize a migration; first restore the exact D1 backup into an isolated environment and rehearse the bundle and recovery path.

## Production

No production D1 migration, account change, or Worker cutover is authorized by this task. Require an explicit later approval after the reviewable runbook and rehearsal are complete.
