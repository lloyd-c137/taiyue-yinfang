# V2.0 Data Flywheel Specification

**Status: partial baseline exists; authoritative attendance and closed-loop intervention are not implemented.** Existing `events` are product behavior evidence and must not be substituted for business facts.

## Flywheel

Normal teacher/admin use → minimal, versioned business and product records → explainable metrics and operational findings → a recorded human action or product change → measured later result → retained, rejected, or revised improvement.

## First testable loops

1. **Teacher efficiency:** lesson open/save events and measured flow time → identify repetitive work/errors → improve roster/batch action → compare same flow again.
2. **Attendance recovery:** real missed/attended sessions → transparent rule and cited rows → assigned follow-up → later real attendance result.
3. **Production quality:** task/device failure and delivery timestamps → actionable model/device cohort → controlled operational fix → compare failure/delivery outcomes.
4. **Learning incentives:** voluntary teacher-recorded preferences and real redemption/points data → transparent catalog organization → subsequent classroom participation, not redemption count alone.

## Event discipline

Separate authoritative facts, product behavior, device telemetry, and recomputable projections. Define schema version, actor/role, entity, student/teacher references only when needed, occurred/recorded time, correlation/source, and an allowlisted payload. No secrets, screen contents, or unnecessary child/parent details.

## Metric contract

Every metric names its numerator, denominator, time window, timezone, source, exclusions, and minimum-data behavior. “Effective lesson consumption” is not defined as point activity; it must be based on confirmed lesson and package policy facts. Low sample size is “insufficient evidence”.
