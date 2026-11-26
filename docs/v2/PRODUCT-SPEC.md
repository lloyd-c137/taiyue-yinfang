# V2.0 Product Specification

**Status: INITIAL BASELINE; implementation pending by phase.** Canonical role and north-star decisions are in [GOAL.md](GOAL.md) and [DECISIONS.md](DECISIONS.md).

## Outcomes

1. Improve reliable, effective use of purchased lessons.
2. Let teachers complete normal classroom records and rewards quickly, without duplicate data entry.
3. Give administrators an accurate view of student, teacher, package, attendance, delivery, and follow-up history.
4. Use measured operational data to improve workflows and product quality.

## Roles

| Role | Allowed work | Explicit boundary |
|---|---|---|
| Teacher | Assigned classes, classroom facts, point grants, assisted redemption, delivery | No package finances or complete business analytics |
| Administrator | Organization, packages, scheduling, attendance correction, profiles, analytics, follow-up, catalog, production | Sensitive reads and exports audited |
| TECH | All same-store administrator operations plus technical orders and authorized printer/device operations through the unified account/session system | Store-scoped; at least one active ADMIN account must remain |
| Student | No platform login | No student account portal or student-side workflow |

## Core flows

- Enrollment fact → one or more course packages → schedule rule → lesson session → attendance → credit-ledger consumption under an administrator-configured policy. Actual PRESENT attendance always consumes one credit; makeup, excused absence, and unexcused absence are configurable. The policy is snapshotted when a lesson closes, so later settings changes never back-charge completed lessons.
- Teacher opens today's lesson → verifies roster → records real attendance → optionally awards points → closes lesson and sees saved results.
- Admin reviews a traceable insight → records owner, action, and follow-up date → records outcome → compares later attendance/consumption.
- Teacher records a student's voluntary catalog favorite and one current wish target → shows the actual available points and price gap → teacher helps redeem through the existing flow; the student never needs an account.
- Teacher helps a student choose a catalog item, personalize a stamp if applicable, checks the real points quote, submits an idempotent redemption, tracks print state, and records handoff.
- Device events and product events inform explainable improvements; no event stream replaces authoritative business records.

## Non-goals

No student login, parent portal, online payment, social features, multi-store SaaS expansion, generic AI agent, or machine-learning churn score in this goal.

## Quality rules

- Missing facts remain “not recorded”; never infer a purchase date, payment, attendance, or remaining credit without evidence.
- Historical relationships and the actor at event time remain queryable.
- A correction is an audited reversal/correction, never an untraceable balance edit.
- UI state must distinguish loading, empty, failure, saved, and partially saved results.
- Catalog popularity and recommendations use real, explainable data and must not create false scarcity.
