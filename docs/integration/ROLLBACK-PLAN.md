# Rollback Plan

Status: A historical Worker-only rollback was exercised; exact staging snapshot restore and local file-level/process-loss migration retry passed in isolated Wrangler D1. The pinned legacy Worker fails multi-store authorization compatibility, so it is not a verified rollback target after multi-store writes. Production D1 recovery remains NOT_TESTED.

- Current Worker is on prior version `f78cdce8-d133-4f8c-9428-e948b962baa5` after rollback from `61561878-492e-4fa5-ad99-6fcd0ce3c5c6`.
- The rollback was successful and `/api/v1/health` returned `env=staging` afterwards.
- Wrangler explicitly states Worker rollback does not roll back D1, R2, KV, or Durable Object bindings/data.
- The exact 2026-11-27 staging backup was restored to isolated local Wrangler D1 and migrated through main `0044`; integrity and FK checks passed. An intentionally failing `0045` rolled back without a ledger row, and a corrected retry committed once. Separately, the pinned synthetic legacy-fixture replay killed the entire Wrangler/workerd process group during a long `0046` migration: no partial DDL, rows, or ledger entry remained, and a corrected retry committed once. Temporary copies were deleted. This verifies local runtime behavior only; it does not prove production D1 recovery or backup restoration after a real production interruption.
- Pinned legacy Worker commit `409a1b5c7eb3c09ebd5a0f983e29b8d11b036c7d` was started against the upgraded synthetic local D1. Its legacy TECH_OWNER login and session still worked, but `/api/v1/tech/devices` exposed printers from both `main` and a synthetic `other` store; `/api/v1/tech/gateways` was scoped to `main`. Therefore this old Worker is not an acceptable rollback target once data exists in multiple stores. This is a test of the pinned branch commit, not proof that it is the exact source of the active Cloudflare version.
- The runtime smoke Worker started against that migrated local copy and accepted a synthetic unified TECH login. No real staging or production account was written, and no Worker deployment occurred.

## Future rollback decision sequence

1. Detect failure and suspend new business/device writes. Preserve the failed Worker logs and D1 migration ledger without dumping personal rows into logs.
2. Identify the active Worker version and exact D1 migration entries from read-only checks. Decide separately whether the failure is code-only, schema-only, or data-related.
3. For a code-only defect, route back only to a Worker that has passed both schema and authorization compatibility against the current data. The pinned legacy TECH Worker fails the multi-store authorization check and must not be used after cross-store data exists. Never assume Worker rollback restores schema or data.
4. For a schema/data defect, do not apply inverse SQL speculatively. Follow the target-specific rehearsed forward-repair or restore procedure, including any writes made after migration.
5. Restore only from the verified backup using the reviewed D1 recovery procedure. Validate integrity, foreign keys, role constraints, balances, orders, models/R2 references and session validity before reopening writes.
6. Resume traffic only after owner acceptance of the Worker/D1 pair and a recorded smoke test. Re-test account login and store scoping without touching real devices.

Production backup/restore and application-level data reconciliation are not yet rehearsed. Production process-loss/interruption recovery remains NOT_TESTED. No production migration or cutover is authorized by this plan.
