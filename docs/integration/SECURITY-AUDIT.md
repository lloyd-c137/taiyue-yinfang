# Security Audit

Status: source review and isolated tests cover the signed local slice path, store/object guards, bounded upload, and result verification; production migration/cutover and real-device checks remain incomplete.

- Old `TECH_OWNER` login/session and cookie: DROP; do not restore.
- Old `/data/schema`, `/data/:table`, linked-record explorer, and generic file preview routes: DROP unless a main-equivalent, store-scoped read API is separately justified.
- Device operations: ADAPT through main auth, TECH guard, store/object ownership, CSRF, idempotency, and audit service.
- Local slicing uses the existing TECH-authenticated API and signed WSS Gateway command, not a browser-callable local execution endpoint. API creation checks same-store model ownership, status/source file/hash/size, Gateway ownership/revocation/heartbeat, and installed P2S profile IDs. Source reads allow up to 90 MiB; output writes require the exact job, store, Gateway, and SENT command and are capped at 24 MiB with one active slice upload per Worker isolate. SHA-256 and bounded 3MF/P2S identity validation gate DONE; failed output is deleted. The cap accounts for the Worker route's full-buffer hashing/parsing and per-isolate memory limit. Full local Node Connector-to-Worker transfer passes in isolation with a synthetic Gateway credential. No printer was connected or commanded.
- 3MF parser improvement must retain bounded ZIP entry sizes/inflation and reject path traversal/ZIP bombs.
- No credentials, access codes, or personal data are to be committed. Saved UI evidence contains only an isolated synthetic local account and an empty-state screenshot.
- Cross-store tests pass in the main API suite for account, profile, files, diagnostics, Gateway commands, and idempotency. Connection-command failure/UNKNOWN hardware behavior remains NOT_TESTED.
- Playwright authenticated a synthetic local TECH account; login routed to `/tech`, slicing page rendered at desktop and mobile sizes, and context API returned 200. Unit tests cover file scope, stale slice expiry to UNKNOWN, cleanup and late-result suppression; cross-store browser denial remains NOT_TESTED. Full Connector transfer passed separately in the isolated end-to-end test; the UI renders a sanitized Chinese explanation for `SLICER_EXECUTION_FAILED`; physical device behavior remains NOT_TESTED.
- Main `0012` model-table rebuild fails in the FK-enforced synthetic SQLite case with an existing order. The passing FK-disabled schema comparison must not be used as evidence that migration constraints were preserved during execution; no production migration path is ready.

- Local slicing failure/retry passes end to end. A direct service test covers the 12-minute stale RUNNING job transition to UNKNOWN, command expiry, and unverified-object deletion; a late result after UNKNOWN is ignored. The real Durable Object clock/alarm path is still NOT_TESTED end to end.
