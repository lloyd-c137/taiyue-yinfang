# V2.0 Architecture

**Status: proposed target based on the V1.2 audit.** Keep a modular monolith; extend established boundaries instead of introducing services or infrastructure without measured need.

## Current baseline

- Web: React, TypeScript, Vite; role routes in `apps/web/src/App.tsx`.
- API: Hono on Workers; domain behavior in route modules and services.
- Data: Cloudflare D1; migrations in `db/migrations`; R2 for model/artifact files; Durable Objects for realtime coordination.
- Production: Python geometry/slicer and gateway, plus the PR #5 Node P2S connector/technical console integration candidate.
- V1.2 analytics derives some attendance-like activity from point grants. This is historical proxy data, not authoritative attendance.

## Target module boundaries

`identity/access` → `classes/relationships` → `enrollment/packages/credit-ledger` → `schedule/lesson-session/attendance` → `points` → `catalog/redemption` → `production/delivery` → `profiles/metrics/follow-up/onboarding`.

Routes validate and authorize. Domain services enforce transactional invariants. D1 constraints and atomic batches protect ledgers and idempotency. Profile and metric services project authoritative records without duplicating mutable facts.

## Reliability rules

- Keep attendance, credit ledger, and point ledger as separate authorities.
- Use stable idempotency keys, unique constraints, conditional updates, and audit events for retries and corrections.
- Record event actor/role, occurrence and recording time, entity, correlation, and schema version where events support business tracing.
- Device state and simulated output never count as business completion without the real state transition required by the dispatch contract.
- Teacher query and mutation paths apply class-scoped object authorization at the API, including exports, search, batch operations, and realtime.

## Integration boundary

PR #5 is merged locally for evaluation. Preserve its protected technical console and its NOT_TESTED/onsite safety distinctions. Review its migration order, role separation, connector protocol, and current incompatibilities before calling it accepted. PR #2's separate remote-control Workers are not integrated because they duplicate the existing platform runtime and require a separate security/design decision.
