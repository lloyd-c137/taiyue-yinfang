# Device Integration

Status: one bounded parser enhancement implemented and unit-tested; local slicing remains NOT_PORTED pending a safe authenticated control path; hardware acceptance NOT_TESTED.

## Main architecture

Main already has `TechShell` at `apps/web/src/pages/tech/index.tsx`, unified `TECH` routing in `apps/web/src/App.tsx`, `orders` routes for manual/AUTO print operations, `admin` printer/Gateway operations, `gateway`/`StoreHub`, `tools/p2s-connection/node-gateway.mjs`, MQTT/TLS client, FTPS client, and bounded sliced-3MF parsing.

## Legacy-only candidates

- The old `TechApp.tsx` exposes richer device detail, connection diagnostics, file operations, supervised trial/native operation UI, and a local slicing UI. Do not port its auth shell or global data explorer.
- The legacy `node-gateway.mjs` adds Bambu Studio discovery, P2S profile listing, and a local `/slice` endpoint. It binds loopback and checks localhost Origin/Host plus a static bootstrap header, limits source size, uses a temporary directory, times out the CLI, and removes temporary files. It still needs review for concurrency limits, output validation/hash, executable trust, path safety, browser-origin model, and production interaction.
- Implemented the legacy parser delta: when `printer_model_id` is absent from `slice_info.config`, the main parser may read `printer_model`, `printer_settings_id`, or `printer_model_id` from `Metadata/project_settings.config`. It uses the existing 1 MiB bounded inflate, CRC verification, UTF-8 validation, and ZIP path/entry guards. Malformed optional JSON is ignored; integrity/size guard errors still fail closed. Regression tests cover the fallback and malformed optional JSON.
- No printer compatibility is inferred from filename. The recovered identity remains source metadata and is not treated as a verified P2S profile by itself.

## Integration rules

Expose features through main routes and TECH/store-scoped authorization. Preserve PRINT_READY, actual telemetry, device identity, bed-clear confirmation, UNKNOWN non-retry semantics, and order/points state. Distinguish software simulation from real-device PASS. No camera, AMS refill, drying, or other unsupported capability may be represented as implemented.

The existing loopback server exposes only bootstrap routes. Its `x-taiyue-bootstrap: 1` header is not user authentication and its Origin allowlist only accepts localhost while the deployed console is public. Do not expose local slicing until an authenticated, store-authorized, origin-safe command path is designed and tested.
