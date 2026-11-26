# V2.0 Data Flywheel Specification

**Status: partial baseline exists.** Course/attendance facts, follow-up, and teacher-mediated wishlists now have authoritative rows; minimal V2 domain events accompany core writes. Migration `0041` adds a first operating product experiment: classes receive stable, balanced STANDARD/COMPACT roster assignments, teacher classroom exposure is recorded idempotently, operation outcomes are joined through the existing versioned behavior events, and administrator results include real lesson/attendance/credit facts plus a low-sample warning. This starts the teacher-efficiency measurement loop, but does not yet establish causal improvement, demonstrate reliable outcome data at useful sample sizes, or complete the other flywheel loops. Existing `events` are product behavior evidence and must not be substituted for business facts.

## Flywheel

Normal teacher/admin use → minimal, versioned business and product records → explainable metrics and operational findings → a recorded human action or product change → measured later result → retained, rejected, or revised improvement.

## First testable loops

1. **Teacher efficiency (measurement slice implemented):** the classroom records open, attendance-save, completion, and failed-attempt events under a random flow ID. Payloads contain only schema version, roster size, observed duration, credit outcome counts, and failure stage; no student identifiers or lesson text. Admin metrics group the flow events and report starts, completions, any observed failure, median completed-flow duration, and average roster size. The UI warns that timing is browser-observed, recoverable failures can coexist with later completion, samples under 10 are insufficient, and the data is not a teacher rating or causal claim. The next loop still needs a concrete workflow improvement and a later comparable measurement.
2. **Attendance recovery:** real missed/attended sessions → transparent rule and cited rows → assigned follow-up → later real attendance result.
3. **Production quality:** task/device failure and delivery timestamps → actionable model/device cohort → controlled operational fix → compare failure/delivery outcomes.
4. **Learning incentives (first slice implemented):** a student voluntarily chooses works with a teacher → the platform stores favorites and one current goal → the catalog shows real points and gap → the teacher helps redeem → admin compares same-student/same-work redemptions after selection and later participation. The first measure is a bounded behavior observation, not an attendance outcome or causal claim. Under 10 selections, the UI labels the sample insufficient. Wishlists persist actor, timestamps, model, and goal; removed choices remain historical rows.

## Event discipline

Separate authoritative facts, product behavior, device telemetry, and recomputable projections. Define schema version, actor/role, entity, student/teacher references only when needed, occurred/recorded time, correlation/source, and an allowlisted payload. No secrets, screen contents, or unnecessary child/parent details.

Product behavior `events` use schema versions 1–2. V2 persists only event-specific allowlisted properties, server recording time, random flow correlation, and the optional product model reference. Student IDs and client clocks from old clients are discarded on ingestion; order IDs, contact fields, and other unknown property keys are not stored. Search queries that resemble a phone number or email are omitted. Exports include the stored schema version. The API tests cover both legacy compatibility and V2 field minimization. Existing historical rows are retained as recorded.

`domain_events` currently accompanies enrollment/package/credit, schedule/session, attendance, follow-up, and wishlist writes. It is deliberately not a complete event stream and has no generic public read endpoint.

## Metric contract

Every metric names its numerator, denominator, time window, timezone, source, exclusions, and minimum-data behavior. “Effective lesson consumption” is not defined as point activity; it must be based on confirmed lesson and package policy facts. Low sample size is “insufficient evidence”.

**Implemented first business metric:** admin `/admin/analytics/lessons` reports completed non-legacy sessions, attendance rate `(PRESENT + MAKEUP) / (PRESENT + MAKEUP + ABSENT)`, and credit coverage from actual `PRESENT` plus contractually billable `MAKEUP` outcomes: `CONSUMED / (CONSUMED + NO_VALID_CREDITS)`. Nonbillable makeup rows are excluded by their saved session policy; contractual `ABSENT`/`EXCUSED` deductions are reported separately and never count as effective lesson consumption. Cancelled, unconfirmed, and future records are excluded as described in the response/UI. Missing denominators return `null`, not 0%. The metric is available for 7/30/90-day rolling windows and one class filter. Existing V1.2 points-derived activity remains separately labeled as historical proxy.
