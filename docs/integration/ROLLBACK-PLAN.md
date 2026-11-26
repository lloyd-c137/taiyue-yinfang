# Rollback Plan

Status: verified Worker-only rollback mechanism; database recovery NOT_TESTED.

- Current Worker is on prior version `f78cdce8-d133-4f8c-9428-e948b962baa5` after rollback from `61561878-492e-4fa5-ad99-6fcd0ce3c5c6`.
- The rollback was successful and `/api/v1/health` returned `env=staging` afterwards.
- Wrangler explicitly states Worker rollback does not roll back D1, R2, KV, or Durable Object bindings/data.
- Therefore, never treat code rollback as database rollback. Any future migration requires an independently verified backup/restore rehearsal and a compatibility plan for both old and new Worker code.
