# Device Integration

Status: bounded local slicer adapter implemented and tested against Bambu Studio CLI with synthetic STL/3MF inputs; remote TECH-authorized job orchestration remains NOT_PORTED; hardware acceptance NOT_TESTED.

## Main architecture

Main already has `TechShell` at `apps/web/src/pages/tech/index.tsx`, unified `TECH` routing in `apps/web/src/App.tsx`, `orders` routes for manual/AUTO print operations, `admin` printer/Gateway operations, `gateway`/`StoreHub`, `tools/p2s-connection/node-gateway.mjs`, MQTT/TLS client, FTPS client, and bounded sliced-3MF parsing.

## Legacy-only candidates

- The old `TechApp.tsx` exposes richer device detail, connection diagnostics, file operations, supervised trial/native operation UI, and a local slicing UI. Do not port its auth shell or global data explorer.
- Selectively adapted the legacy slicer capability into `tools/p2s-connection/slicer.mjs`, without restoring its browser-callable `/slice` endpoint. The adapter discovers local Bambu Studio, reports only installed P2S nozzle/material profiles, accepts a strict source filename and P2S profile ID, validates basic ASCII/binary STL structure, uses argv-only CLI invocation, private temp directories, 90 MiB input/output bounds, one-at-a-time concurrency, a 10 minute timeout, bounded 3MF ZIP preflight (2,000 entries / 200 MiB expanded, no ZIP64, traversal or symlinks), output ZIP structure and SHA-256, and always cleans temp files.
- The CLI must receive `--slice 0` before `--export-3mf`; without it, the CLI can successfully export an unsliced project. This was experimentally observed and fixed. On 2026-11-27, the installed Bambu Studio CLI sliced a synthetic watertight 20 mm cube using the installed P2S 0.4 mm / Generic PLA profile from both STL and 3MF inputs. Main API `inspectSliced3MF` accepted both outputs: STL input produced 61,972 bytes / SHA-256 `c8ddec9bcb9acb596e3f394b736f8593bb0cb56dc825a5f0547d2d4809efaf60`, 627 seconds; 3MF input produced 61,967 bytes / SHA-256 `a1d5b32530aea6e7610ab2a95ba01ec129dac0c089660d3e8814b65d49a9ac99`, 628 seconds. Both reported `SLICED`, `printable=true`, `printerModelId=Bambu Lab P2S`, one plate, one filament and nozzle 0.4 mm. The CLI binary was signed by Bambu Lab's Developer ID Team `T3UBR9Y3B2`. This is software-only synthetic evidence, not a real-device/material validation.
- Automated connector tests cover installed profile discovery, `--slice 0`, argv safety, profile and path validation, temp output/hash, timeout, concurrency, invalid ZIP output, bounded 3MF expansion and traversal rejection. A direct job route is still blocked on defining signed model-slice job ownership/status and narrowly scoped R2 source/output authorization. The existing bootstrap header is not user authentication and must not expose slicer execution to arbitrary browser requests.
- Implemented the legacy parser delta: when `printer_model_id` is absent from `slice_info.config`, the main parser may read `printer_model`, `printer_settings_id`, or `printer_model_id` from `Metadata/project_settings.config`. It uses the existing 1 MiB bounded inflate, CRC verification, UTF-8 validation, and ZIP path/entry guards. Malformed optional JSON is ignored; integrity/size guard errors still fail closed. Regression tests cover the fallback and malformed optional JSON.
- No printer compatibility is inferred from filename. The recovered identity remains source metadata and is not treated as a verified P2S profile by itself.

## Integration rules

Expose features through main routes and TECH/store-scoped authorization. Preserve PRINT_READY, actual telemetry, device identity, bed-clear confirmation, UNKNOWN non-retry semantics, and order/points state. Distinguish software simulation from real-device PASS. No camera, AMS refill, drying, or other unsupported capability may be represented as implemented. Local slice output must pass the main API's bounded `inspectSliced3MF` checks and be bound to the exact source hash, P2S profile, store, and authorized request before it can be used by a print task.

The existing loopback server exposes only bootstrap routes. Its `x-taiyue-bootstrap: 1` header is not user authentication and its Origin allowlist only accepts localhost while the deployed console is public. Do not expose local slicing until an authenticated, store-authorized, origin-safe command path is designed and tested.
