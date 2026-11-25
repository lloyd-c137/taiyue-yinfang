# V2.0 Decisions

| ID | Decision | Reason / consequence | Status |
|---|---|---|---|
| V2-D001 | North star is effective, real lesson consumption | Point grants, clicks, redemptions, and prints are supporting measures only | Accepted |
| V2-D002 | Student does not log in | Current V1.1 boundary; teachers assist redemption; no student UI/API self-service restoration | Accepted |
| V2-D003 | Attendance and course credits are independent from points | Prevent inferred attendance or reward activity from consuming course packages | Accepted |
| V2-D004 | Keep a modular monolith and current stack | Avoid service/infrastructure cost without evidence | Accepted |
| V2-D005 | Legacy point-inferred attendance remains labeled proxy | Historical V1.2 continuity without fabricating facts | Accepted |
| V2-D006 | P2S physical operations require separate onsite authorization | Code/device telemetry is not physical acceptance | Accepted |
| V2-D007 | PR #5 tech console is evaluated/integrated on V2 branch, not merged to main | Allows conflict resolution, regression tests, and later draft PR review | In progress |
| V2-D008 | PR #2 separate remote Workers are not integrated in phase 0 | Overlaps existing Workers/DO/Node Connector technical boundary; security and runtime duplication need evidence first | Provisional |
| V2-D009 | Product UI is Chinese-only | Explicit user direction in the current project history | Accepted |
| V2-D010 | Remove authenticator setup and MFA login; retain password/session and role-based authorization | User explicitly requested removal to reduce login friction. Migration `0031` clears stored TOTP secrets and pending setup state; account lockout, password rules, secure session cookies, expiry, and server-side role/object scopes remain | Accepted |
| V2-D011 | Scope business sessions and logout revocation to the Worker's configured `STORE_ID` | Each runtime represents one store. A foreign-store session must not authenticate, leak identity, be used for idempotency, or be revoked by another store runtime; verified with two local Workers over one isolated D1 | Accepted |
| V2-D012 | Mount the TECH_OWNER router before broad `/api/v1` business routers | Technical sessions have a separate identity boundary; wildcard business authentication must not intercept technical login/session routes. Runtime integration verifies both cross-role denials | Accepted |
