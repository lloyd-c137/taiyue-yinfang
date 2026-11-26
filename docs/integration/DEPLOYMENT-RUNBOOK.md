# Deployment Runbook

Status: NOT READY. This document is not authorization to deploy or migrate data.

## Current route

`https://taiyue.lloydev.site` is bound to Worker `taiyue-api-staging` and D1 `taiyue-staging`; health reports `env=staging`. The production D1 ID in main is a placeholder. Current active Worker version is the prior legacy deployment `f78cdce8-d133-4f8c-9428-e948b962baa5`.

## Preconditions for a future staging rehearsal

- Complete and test the explicit legacy schema bridge in isolated databases.
- Confirm exact Worker bindings, secrets, R2 keys, DO compatibility, and migration ledger.
- Convert only explicitly authorized accounts using the unified user service.
- Verify database constraints and application smoke flows before switching traffic.
- Keep Worker rollback and D1 recovery steps separate; Worker rollback does not revert D1.

## Production

No production D1 migration, account change, or Worker cutover is authorized by this task. Require an explicit later approval after the reviewable runbook and rehearsal are complete.
