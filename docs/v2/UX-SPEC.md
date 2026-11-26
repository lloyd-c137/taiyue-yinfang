# V2.0 UX Specification

**Status: initial role-based baseline; browser acceptance pending.** Maintain Taiyue's warm, friendly visual identity and the explicit Chinese-only preference from the current product session.

## Teacher shell

Primary navigation: 工作台 / 课堂 / 帮兑换 / 发成品. Keep 单独登分 discoverable. The first screen prioritizes today's lessons and concrete pending work, not business analytics.

Classroom default: open the scheduled lesson, load roster, support class-wide attendance and reward defaults, allow per-student correction, save one coherent result, and show a clear completion receipt. Do not make teachers re-enter student/class/time already known to the system.

## Administrator shell

Organize around 工作台、教学运营、学习激励、生产管理、经营管理、系统. Cross-links from metrics and insights must open the relevant source profile/lesson/order.

## Interaction requirements

- Prefer sensible defaults and batch actions with per-row exceptions.
- Confirm only for destructive/high-impact actions; explain what changes.
- Every action reports saved, rejected, or partially completed rows.
- No fake metrics, empty chart scaffolding, placeholder controls, or unlabeled status colors.
- Teacher mobile/tablet and administrator desktop/tablet layouts must be tested at the viewport matrix in [ACCEPTANCE.md](ACCEPTANCE.md).

## Accessibility and responsive requirements

Keyboard order, visible focus, semantic headings/labels, sufficient contrast, reduced motion, touch targets, and screen-reader announcements for saved results are part of acceptance.
