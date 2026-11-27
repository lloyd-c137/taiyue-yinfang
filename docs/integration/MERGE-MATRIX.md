# Merge Matrix

Policy: classifications apply to the legacy delta against `origin/main`; any user-worktree modification is separately marked and is not included by default.

| Legacy path | Status | Decision |
|---|---|---|
| `README.md` | ADAPT | Updated the Connector guide to describe unified TECH pairing, signed local slicing, gated device workflows, explicit per-operator IP allowlisting and remaining hardware acceptance limits. |
| `apps/api/src/lib/auth.ts` | KEEP_NEW | Unified sessions and main auth policy win. |
| `apps/api/src/lib/core.ts` | KEEP_NEW | Preserve main store-scoped primitives and audit behavior. |
| `apps/api/src/lib/p2s-3mf.ts` | PORT | Bounded `project_settings.config` printer identity fallback implemented; existing parser guards retained. |
| `apps/api/src/routes/auth.ts` | KEEP_NEW | Main unified login and MFA removal are canonical. |
| `apps/api/src/routes/catalog.ts` | KEEP_NEW | Do not import legacy catalog and fulfillment semantics without a main product decision. |
| `apps/api/src/routes/gateway.ts` | KEEP_NEW | Preserve main CSRF, auth, and Gateway protocol. |
| `apps/api/src/routes/tasks.ts` | KEEP_NEW | Preserve main order, idempotency, points, refund, and task-state rules. |
| `apps/api/src/routes/tech.ts` | ADAPT | Extract only useful device operations into unified auth/TECH/store-scoped routes; drop independent TECH_OWNER auth and global explorer. |
| `apps/api/src/services/gateway.ts` | KEEP_NEW | Main StoreHub/Gateway behavior is authoritative. |
| `apps/api/src/services/tasks.ts` | KEEP_NEW | Do not port legacy STOCK/print mutations over main business rules. |
| `apps/api/test/p2s-3mf.test.ts` | PORT | Added regression coverage for valid fallback metadata and malformed optional JSON. |
| `apps/web/src/App.tsx` | KEEP_NEW | Main route tree and unified login win. |
| `apps/web/src/components/LanguageSwitcher.tsx` | KEEP_NEW | Main product/i18n behavior wins; no old branch deletion. |
| `apps/web/src/components/ui.tsx` | KEEP_NEW | Avoid unrelated shared UI changes. |
| `apps/web/src/i18n/index.ts` | KEEP_NEW | Keep main locale architecture. |
| `apps/web/src/i18n/locales/en-US/tech.json` | ADAPT | Reuse only strings needed by selected features in the main locale structure. |
| `apps/web/src/i18n/locales/zh-CN/tech.json` | ADAPT | Reuse only strings needed by selected features in the main locale structure. |
| `apps/web/src/lib/api.ts` | KEEP_NEW | Main API client and CSRF/idempotency handling win. |
| `apps/web/src/lib/auth.tsx` | KEEP_NEW | Main session/client state wins. |
| `apps/web/src/pages/Auth.tsx` | KEEP_NEW | Main sign-in copy and route behavior win. |
| `apps/web/src/pages/admin/index.tsx` | KEEP_NEW | Keep current admin UI and route set. |
| `apps/web/src/pages/shared/TaskDetail.tsx` | KEEP_NEW | Keep main task state and role behavior. |
| `apps/web/src/pages/student/index.tsx` | KEEP_NEW | Main student boundary and current UI win. |
| `apps/web/src/pages/student/make.tsx` | KEEP_NEW | Main product scope wins; no legacy student-side workflow restoration. |
| `apps/web/src/pages/tech/TechApp.tsx` | DROP | Do not restore separate app/auth shell; use it only as a reference for selected device workflows. |
| `apps/web/src/styles.css` | KEEP_NEW | Avoid importing old global styling. |
| `db/migrations/0012_student_favorites.sql` | DROP | Name and lineage conflict; main `0028_student_wishlists.sql` is canonical. |
| `docs/P2S-NATIVE-CONSOLE-CAPABILITIES.md` | ADAPT | Reconcile capability claims with the unified UI and real test evidence. |
| `packages/shared/src/schemas.ts` | KEEP_NEW | Main request schemas are authoritative. |
| `scripts/check-password-login.py` | ADAPT | Useful role-boundary smoke test, but extend for TECH and main login semantics; do not pass credentials in command history. |
| `scripts/e2e.py` | KEEP_NEW | Main E2E flows take precedence. |
| `scripts/ui_smoke.py` | KEEP_NEW | Main route assumptions take precedence. |
| `tools/p2s-connection/dev-lan.mjs` | ADAPT | Removed the implicit legacy printer IP and changed the UI probe to unified `/tech/printers`. The launcher inherits only operator-provided `TAIYUE_P2S_ALLOWED_IPS`; with none configured, Connector printer access remains closed. |
| `tools/p2s-connection/node-gateway.mjs` | ADAPT | Keep the signed Gateway transport and avoid the legacy static-header `/slice` endpoint. The bounded local slicing core and unified signed slice-job lifecycle are implemented and tested. Reuse the existing validated MQTT speed command only through the unified TECH supervised-trial operation path; no legacy route or independent print state machine is restored. |

## Uncommitted legacy workspace changes (not in the commit above)

| Path | Status | Handling |
|---|---|---|
| `apps/api/src/lib/crypto.ts` | KEEP_NEW | The dirty worktree lowers PBKDF2 from main's 210,000 to 100,000. Current main's exact verifier accepted a synthetic 210,000-iteration legacy hash in local Wrangler `workerd`; keep the stronger main setting. |
| `apps/api/src/routes/tech.ts` | DROP | Dirty edits modify the separate TECH_OWNER auth path; unified `users`/`sessions` and TECH role are canonical. |
| `apps/api/wrangler.jsonc` | BLOCKED | Contains account, D1 binding, and custom-route changes. These infrastructure-specific values remain only in the user's dirty worktree and were not copied or published. |
| `apps/web/src/i18n/locales/en-US/auth.json` | ADAPT | Removed the now-unused password-reset copy key while preserving main locale structure. |
| `apps/web/src/i18n/locales/zh-CN/auth.json` | ADAPT | Removed the obsolete “ask your teacher to reset” key; matching main login-page password-reset guidance was removed. |
| `apps/web/src/pages/Auth.tsx` | ADAPT | Main unified login remains; removed the remaining password-reset prompt, retaining the role guidance. |
| `tools/tech-console/bootstrap-owner.mjs` | DROP | Independent TECH_OWNER bootstrap is explicitly obsolete. |
| `result.json` | BLOCKED | Untracked JSON; content was not read, copied, or committed because its purpose and sensitivity are unknown. |

The seven modified tracked files and one untracked `result.json` were re-audited read-only on 2026-11-27. No changes were made in the original worktree. The auth UI/locale intent was adapted onto main's unified sign-in page; old bootstrap changes remain DROP with the independent TECH_OWNER tool. `git diff --check` reported no whitespace errors.
