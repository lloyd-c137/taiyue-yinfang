# V2.0 Implementation Plan

**Status: active; isolated V2 branch and baseline established; domain, teacher/admin operations, profiles, incentives, and analytics are progressing in parallel milestones.** Detailed acceptance lives in [ACCEPTANCE.md](ACCEPTANCE.md) and live status in [PROGRESS.md](PROGRESS.md).

1. **P0 Audit/integration:** fetch latest main; isolate branch; inspect PR #5/#2 and local branches; merge safe tech-console/connector changes; establish clean build/migration/test baseline.
2. **P0 Domain foundation:** enrollments, packages, credit ledger, schedule rules, lesson sessions, attendance and correction/idempotency.
3. **P0 Teacher operations:** today's lesson workbench, rosters, fast attendance, optional points and coherent saved result.
4. **P0 Admin records:** package/schedule administration, complete student and teacher profiles, historic relationships and audited corrections.
5. **P1 Incentives/commerce:** teacher-mediated wishlists, improved catalog/search/affordability, assisted redemption and delivery analytics.
6. **P1 Onboarding:** role-specific versioned practice engine isolated from real business/device writes.
7. **P1 Flywheels:** metrics contract, explainable findings, assigned follow-up, later outcome verification, teacher-efficiency and production loops.
8. **P1 Security/UX:** object/field/export/realtime access audit, responsive browser acceptance, performance and accessibility fixes.
9. **Release preparation:** migration rehearsal, restore, docs, draft PR, CI evidence; no production deploy.

Phase gates are evidence-based. When a real device or external approval blocks one path, continue independent software work and record that path NOT_TESTED/BLOCKED.
