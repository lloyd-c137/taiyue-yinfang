# Security Audit

Status: source review plus bounded parser regression; migration audit found a populated-data FK blocker. Live role-route and device command audits remain incomplete.

- Old `TECH_OWNER` login/session and cookie: DROP; do not restore.
- Old `/data/schema`, `/data/:table`, linked-record explorer, and generic file preview routes: DROP unless a main-equivalent, store-scoped read API is separately justified.
- Device operations: ADAPT through main auth, TECH guard, store/object ownership, CSRF, idempotency, and audit service.
- Local slice endpoint: loopback bind and strict Origin/Host are positive controls; static `x-taiyue-bootstrap: 1` is not user authentication. Review public-site origin and private-network behavior, auth capability, request bounds, concurrency, CLI path trust, output validation, and cleanup before port.
- 3MF parser improvement must retain bounded ZIP entry sizes/inflation and reject path traversal/ZIP bombs.
- No credentials, access codes, personal data, or screenshots are to be committed.
- Cross-store tests pass in the main API suite for account, profile, files, diagnostics, Gateway commands, and idempotency. Connection-command failure/UNKNOWN hardware behavior remains NOT_TESTED.
- Playwright loaded the actual main login UI; API calls returned 500 with no local Worker. This does not establish authenticated role-route security. Browser role validation is NOT_TESTED.
- Main `0012` model-table rebuild fails in the FK-enforced synthetic SQLite case with an existing order. The passing FK-disabled schema comparison must not be used as evidence that migration constraints were preserved during execution; no production migration path is ready.
