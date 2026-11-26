# Data schema PoC

Canonical metadata schema: [`experiments/model-hub/schemas/model-metadata.schema.json`](../../experiments/model-hub/schemas/model-metadata.schema.json).

The PoC normalizes source identity, external ID, source URL, title, author, categories, rating, license state, fetched timestamp and adapter version. Rights are per-action fields rather than one Boolean: commercial use, modification, image display, physical distribution and digital redistribution. Every permission defaults to `UNKNOWN`; an extractor may record a label but must not convert a label into legal approval.

Artifact records add original file name, classified type (`STL_BINARY`, `STL_ASCII`, `3MF_PROJECT`, `SLICED_GCODE_3MF`, `STEP`), byte length, SHA-256, MIME type, authorizing person and evidence reference. Never store credential values. Store evidence references to permission correspondence in a restricted system, not the correspondence itself in this manifest.

3MF preflight has bounds: source file 100 MiB; 5,000 ZIP entries; 500 MiB total expanded size; compression ratio 200; no encrypted entries; no absolute/traversal paths; required `3D/3dmodel.model`; CRC checked; never extracted. This does not make hostile XML safe to parse or perform geometry validation.

## Existing platform mapping

The current `models` table can hold source keys, processed handles, cover, license note, adapter version, source URL/author/category/rating, estimated production data and status. Keep source file, generated QD18 derivative, project 3MF, and sliced `.gcode.3mf` as separate artifacts. No schema migration is justified by this PoC alone; current `license_note` is insufficient as a durable rights decision record and a future production change needs a reviewed migration.
