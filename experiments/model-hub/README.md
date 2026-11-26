# Model Hub feasibility PoC

This is an isolated, local-only proof of concept. It reads CSV/JSON metadata and inspects user-selected local STL/3MF/STEP files. It has no HTTP client, makes zero network requests, writes no catalog database, and does not upload or move the supplied files. Rights remain `UNKNOWN` unless a separate evidence review is recorded.

## Run

From the repository root:

```sh
python3 -m unittest discover -s experiments/model-hub/tests -v
python3 experiments/model-hub/scripts/inspect_local.py data/makerworld-models.csv
```

An artifact check requires both `--authorized-by` and `--authorization-reference`. Example references must point to actual permission evidence; the placeholder below is not itself evidence:

```sh
python3 experiments/model-hub/scripts/inspect_local.py path/to/metadata.csv \
  --artifact path/to/authorized-model.3mf \
  --authorized-by 'creator name' --authorization-reference 'permission record ID'
```

3MF is checked as a bounded ZIP container without extraction. This is a structural preflight, not a full geometry, malware, printability, or legal review.

## Evidence and boundaries

See [`results/`](results/) and [`../../docs/model-hub/FINAL-REPORT.md`](../../docs/model-hub/FINAL-REPORT.md). Do not enable network fetching without verified platform authorization and an explicitly approved access path.
