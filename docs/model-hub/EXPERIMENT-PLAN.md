# Experiment plan and results

This is the executed plan. Access permission is a gate before every platform-originating request.

| ID | Experiment | Planned sample | Actual | Status |
|---|---|---:|---:|---|
| E01 | Official endpoints and rules | official documentation/terms | terms returned 403; CN robots disallows `/policies`; no API docs or approved access issued | BLOCKED |
| E02 | OpenBambuAPI endpoint behavior | one permitted model | source docs only; no official/public permission and JWT required | BLOCKED |
| E03 | Archive project | code + local parser | latest source/license and fetch pathways audited; no license file; remote workflow not run | PARTIAL |
| E04 | Scraper project | code + small sample | repository metadata/README inspected; no license file found; default 100 pages/category; not run | PARTIAL |
| E05 | Third-party APIs | one request each | provider docs and prices inspected; no authorized keys; no requests | BLOCKED |
| E06 | Metadata normalization | 10–20 authorized remote models | 491 local CSV rows normalized; 491 unique IDs; remote sample 0 | PARTIAL |
| E07 | Print-profile metadata | permitted model/profile | provider examples/docs only; actual profile 0 | BLOCKED |
| E08 | Real file acquisition | 3–5 licensed files | 0 third-party files; 1 synthetic STL and 1 synthetic 3MF parser fixture | PARTIAL |
| E09 | License rights | representative models | no row-level evidence; rights preserved as UNKNOWN | BLOCKED |
| E10 | Processing pipeline | authorized geometry | synthetic cube through load/attach/estimate | PASS (synthetic only) |
| E11 | Alternative sources | allowed source | Printables desktop/slicer workflow confirmed; no API or grant established | PARTIAL |
| E12 | 491 resource plan | representative 10–20 | baseline audit and scaling arithmetic; acquisition sample 0 | PARTIAL |

## Reproduce the local experiment

```sh
python3 -m unittest discover -s experiments/model-hub/tests -v
python3 experiments/model-hub/scripts/inspect_local.py data/makerworld-models.csv --out /tmp/modelhub-catalog-inspection.json
```

The QD18 integration experiment used an in-memory synthetic 30×30×20 mm cube exported to a temporary STL file, then `gateway/taiyue_gateway/engine/handles.py::{load_body,attach_adapter,estimate}`. It neither used third-party geometry nor wrote R2, a database, or printer commands. Exact measurement is in `PIPELINE-TEST.md`.
