# Final report — Model Hub feasibility experiment

**Research snapshot:** 2026-11-26 (Asia/Singapore) · **Branch:** `research/model-hub-feasibility` · **Base:** V2 commit `1d94a29`.

## Result

Taiyue can build a reliable workflow for a **curated, locally imported set of authorized assets**. The PoC proves normalization/deduplication of the existing 491-row metadata file, bounded STL/3MF structural inspection with hashing and explicit authorization evidence, and one synthetic geometry flow through the existing QD18 engine. This is sufficient evidence for a small isolated import pilot after genuine author permissions are supplied.

Taiyue cannot currently substantiate an automated legal MakerWorld supply system. Official terms/API access could not be verified; third-party APIs need credentials/contracts and only expose provider claims; MakerWorld item rights are missing from all 491 rows. No real MakerWorld metadata API, print profile, file download, authorization, P2S fit, or licensed geometry was tested. This is a real access/rights blocker, not an implementation failure.

## Status summary

| Area | Status | Evidence |
|---|---|---|
| 491 baseline | PASS | 491 rows, 491 unique IDs, 0 committed assets, no license fields |
| local CSV/JSON import PoC | PASS | 5 tests; 491/491 normalized, 0 errors |
| bounded STL/3MF local inspection | PASS (synthetic only) | binary STL / synthetic ZIP 3MF tests, SHA-256, traversal rejection |
| QD18 processing bridge | PASS (synthetic only) | cube is watertight before/after adapter |
| Official MakerWorld API and access permission | BLOCKED | terms HTTP 403, CN robots disallows `/policies`; no official grant verified |
| Real remote metadata / print profiles | NOT_TESTED | prohibited/unauthorized in available context |
| Real model acquisition / license | BLOCKED | no authorized sample or permission evidence |
| Alternative automatic source | NOT_TESTED | provider docs are not enough; no key/contract |
| Costs for storage/compute/people | PARTIAL | provider claims and formulas; no measured real files |

## Answers to core questions

1. MakerWorld metadata through APIs: unofficial descriptions exist; no officially approved public API was verified.
2. STL/3MF from platform: described endpoints need login/JWT; no permitted route established. Creator-supplied/authorized local file works with PoC.
3. Reusable OSS: OpenBambuAPI is documentation of reverse-engineered APIs; mw_archive_py lacks a repository LICENSE and includes restricted-access handling; scraper lacks LICENSE and broad crawl behavior. None is approved for reuse or automated execution.
4. Search/batch: provider claims exist, but no compliant live access was exercised. Local import dedupes all 491 rows and can inspect local batches.
5. Existing 491 files: zero are committed in this repo. No access to private R2 was attempted.
6. Print duration/material/colors: published profile metadata may expose these via providers, but this was not tested; true production figures require the chosen printer/material/nozzle and local slice.
7. License auto-detection: labels can be stored, but rights must not be auto-approved; per-item human review is required.
8. Existing processing engine: synthetic STL passes through QD18; real source formats and realistic forms remain unvalidated.
9. Scale: API call arithmetic is small relative to file storage and human rights/quality review; actual capacity/cost remains unknown pending real authorized sample.
10. Recommendation: curated creator-authorized models + local batch adapter now; pursue official partnership; manual import fallback.

Details: [`MODEL-BASELINE.md`](MODEL-BASELINE.md), [`API-FEASIBILITY.md`](API-FEASIBILITY.md), [`LICENSE-REVIEW.md`](LICENSE-REVIEW.md), [`PIPELINE-TEST.md`](PIPELINE-TEST.md), [`COST-ANALYSIS.md`](COST-ANALYSIS.md), [`DECISION-MATRIX.md`](DECISION-MATRIX.md).

## External blockers and next evidence needed

Obtain written MakerWorld API/automation access terms, approved endpoint documentation, and a permitted test identity; or obtain creator-authorized model files and explicit rights covering physical rewards, modifications/QD18, cover display and internal storage. After that, run only a 10-model sample, record raw-response provenance safely, measure a real 3MF parse and P2S slice, and decide whether to add a remote source adapter. No deployment or production data changes were made.
