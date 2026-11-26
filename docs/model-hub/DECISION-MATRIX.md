# Decision matrix

Hard gate: access authorization and item rights must both pass. A strong feature score cannot compensate for an unknown permission state.

Legend: `Y` evidence present, `N` absent/unsupported, `?` not proven. Metadata/file/profiles distinguish advertised capability from this task's real test.

| Option | Metadata/search | File/profile data | Access gate | Item rights | Maintainability / cost | Decision |
|---|---|---|---|---|---|---|
| MakerWorld official API | ? | ? | ?; official public docs not verified | ? | ? | pursue official written access, BLOCKED now |
| OpenBambuAPI | documented unofficial routes | profiles + 3MF endpoint described | N; reverse-engineered, JWT, undocumented | ? | medium / unknown | don't integrate or call |
| mw_archive_py | local index/archive | local 3MF parse and file archive | N for remote flow in this study; cookies/API/curl and Cloudflare-clearance handling found | ? | medium / self-hosted | not reusable now; no project LICENSE file in checkout |
| JuliusStein scraper | CSV/JSON categories/detail fields | no file download claim verified | ?; broad crawling default, no approval | ? | low code footprint / no license found | reference only; not run |
| API.SH | rich search/detail/profile fields claimed | files not served; profile fields claimed | ?; provider key, underlying source rights unresolved | ? | published low per-call claims; response archive/retention | candidate only after terms/legal review, archive opt-out and authorized key |
| FetchLayer | rich metadata/profile/file manifest claimed | model binaries not established | ?; provider key, underlying source rights unresolved | ? | published per-call pricing; transient processing is provider claim | candidate only after MakerWorld-specific contract, review/key |
| Apify community actor | rich metadata claimed | no model files | N for this task: proxy rotation on blocks is part of actor | ? | metered per-result claim | reject for current boundaries |
| Printables / Thingiverse UI | user-driven search | STL/3MF through client UI | Y for documented manual UI path only | per-item license still ? | human labor | manual fallback if terms reviewed |
| Creator direct authorization | creator-authorized records | direct files possible | Y when provided by creator | Y only to documented scope | human cost, stable supply | preferred source channel |
| Local batch import | CSV/JSON + local files PASS in PoC | STL/3MF structure and QD18 synthetic bridge PASS | Y for local files with evidence reference | enforced as required input; sufficiency manual | low infrastructure; human review | primary implementation path |

Specific source evidence and caveats are in `API-FEASIBILITY.md`, `LICENSE-REVIEW.md`, and `RESEARCH.md`.
