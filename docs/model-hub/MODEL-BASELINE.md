# Model resource baseline

**Snapshot:** branch `research/model-hub-feasibility`, base commit `1d94a29`; audited 2026-11-26 (Asia/Singapore). This is a repository snapshot, not a live or production database query.

## Inventory

| Check | Observed | Evidence |
|---|---:|---|
| CSV data records | 491 | `data/makerworld-models.csv`, parsed with Python `csv.DictReader` |
| URLs / unique numeric model IDs | 491 / 491 | All URLs use `makerworld.com.cn/zh/models/{digits}` |
| duplicate IDs | 0 | Parsed ID count vs unique count |
| unique model names | 482 | Nine excess duplicate-title rows; some repeat labels are different models |
| grades | 1–2年级: 241; 4–6年级: 208; both: 42 | CSV aggregate |
| missing weighted rating | 77 | CSV column aggregate; do not fill from another rating field |
| missing average-star rating | 77 | CSV column aggregate |
| unique source category strings | 30 | CSV aggregate; largest groups are toys/games 105, décor/household 90, animals/miniatures 79 |
| missing author / category / URL | 0 / 0 / 0 | CSV column aggregates |
| committed STL/3MF/STEP/G-code.3MF assets | 0 | `git ls-tree -r --name-only HEAD` extension inventory |
| license/permission fields in CSV | 0 | Header inspection |

All 491 records are index metadata only. The generator says they are imported as `NEEDS_FILE` until an administrator obtains a file; migration `0012_teacher_only_makerworld.sql` inserts no source artifact key, processed handle key, or cover key. No production database was read or modified. Zero committed model files does not prove that no files exist in private R2, local ignored directories, or external systems.

## Existing processing path

The existing model table has `source_key`, `handle_stl_key`, `cover_key`, dimensions, estimated grams/seconds, `license_note`, `adapter_version`, source URL/author/category/rating/rank, and workflow status. `apps/api/src/routes/catalog.ts` accepts administrator uploads of STL/3MF up to 100 MiB, stores objects under `models/{id}/source[ -vN ].{ext}`, hashes and registers them, then enqueues `model.validate`. The gateway calls `load_body` / `attach_adapter` and writes `handle.stl`. QD18-v1 geometry is custom and repository-specific. The existing listing path requires validated model artifacts; no import path should mark a record ready by metadata alone.

The gateway's model path currently relies on `trimesh`, `manifold3d`, `shapely`, and other Python dependencies declared in `gateway/requirements.txt`. STL and 3MF source are accepted by the upload route; STEP is not currently accepted there. Sliced `.gcode.3mf` is a distinct production artifact and must not be treated as an editable source model.

## Data quality / rights implication

Popularity and dates in the CSV are a historical selection snapshot, not fresh platform values. The rows contain no model-specific license or creator permission evidence. Therefore commercial use, physical reward distribution, modifications for QD18, cover display, and file storage are all `UNKNOWN`; these 491 rows cannot automatically progress to `LICENSE_APPROVED` or `READY_FOR_REVIEW`.
