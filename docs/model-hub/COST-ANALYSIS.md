# Scale and cost analysis

## Measured basis and assumptions

The checked-in inventory has 491 metadata rows. Committed source model files: zero, so a real mean payload size or production processing time cannot yet be measured. A synthetic cube proved the QD18 software path but is not a representative benchmark. The 3MF/STEP limits in the PoC are safety caps, not observed file-size averages. For arithmetic only, metadata refresh is one detail call/model plus 1 search/import call and files are retained once each; profile endpoints/calls can multiply metadata request count. We avoid inventing a representative artifact size.

| Models | Metadata detail calls/refresh* | Illustrative provider calls** | File storage requirement |
|---:|---:|---:|---|
| 491 | 492 | API.SH at $1/1k-plan claim: about $0.49 per 491 calls (or $0.98 pay-as-you-go); FetchLayer $1.99/1k claim: about $0.98; Apify from $2.82/1k results: about $1.39 | `N × measured mean bytes`; currently unknown |
| 1,000 | 1,001 | $1.00 / $1.99 / $2.82, respectively | unknown until authorized sample |
| 10,000 | 10,001 | $10 / $19.90 / $28.20, respectively | unknown until authorized sample |
| 100,000 | 100,001 | $100 / $199 / $282, respectively | unknown until authorized sample |

`*` One full metadata refresh only; search pagination and N print-profile requests add calls. `**` Provider-published pricing snapshots from their current public pages, not tested quotes, not necessarily the minimum purchase, and not a permission assessment. API.SH has a $15 pay-as-you-go top-up minimum; FetchLayer uses its credit/subscription terms; Apify compute/platform pricing may change. API.SH may retain/archive responses; its privacy policy offers opt-out on request. Do not treat these arithmetic amounts as total cost or assume the lowest nominal cost is the acceptable provider.

For measured mean source size `S` MiB, derived mesh fraction `D`, sliced artifact fraction `G`, average profiles `P`, and refresh interval `R` days:

```text
source storage = N × S
derived storage = N × D
sliced storage = N × G
monthly metadata calls ≈ N × (1 + P) × 30/R
bandwidth per full acquisition ≈ N × (S + D + G)
```

R2 costs, egress, image bytes, CPU wall time, slicing compute, and human licensing/quality review are **NOT ESTIMABLE** until sample artifacts, account pricing and timed authorized review are available. Labor is likely the dominant cost: rights and physical quality need per-model human evidence. At 10k/100k, obtaining permission for each model and preserving revocation/expiry evidence is the bottleneck before API call cost.

## Strategy comparison

- A full mirror has maximum storage/rights burden and becomes the most expensive and legally exposed; reject.
- B broad index with on-demand acquisition reduces storage but still leaves access terms and creator permissions unresolved for every chosen item; not the primary source strategy.
- C a curated set of creator-authorized models, imported in batches with rights evidence and measured production checks, has bounded review/storage cost and best fits the current 491-item library; recommend.
