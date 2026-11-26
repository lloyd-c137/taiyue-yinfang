# Research record

**As of:** 2026-11-26, Asia/Singapore. This study separates primary repository evidence, service-provider claims, and executed local experiments. No real MakerWorld model file was downloaded and no account/token was used.

## Key findings

1. The checked-in 491-row source is an index, not an asset library. There are zero committed model payloads and no license evidence column.
2. MakerWorld CN `/robots.txt` was retrieved with an ordinary request and explicitly disallows `/policies`. The two terms-page URLs returned 403 (MakerWorld global and CN). We stopped there and did not try another host, browser challenge, or session credential. The pages' legal terms and whether any contractual automation permission is available remain **unverified**.
3. OpenBambuAPI labels its MakerWorld endpoints as reverse-engineered from Bambu Handy traffic, undocumented by the platform, Bearer-JWT authenticated, and notes Cloudflare protection on an alternate host. It is not an official public developer API, nor evidence of permission. No endpoint was called.
4. The current `mw_archive_py` checkout (commit `75da587`, 2026-04-30) offers local 3MF ingest and a broad archive. Its code also fetches MakerWorld pages/API and files using cookies/tokens, tries `requests` then `curl`, and explicitly discusses Cloudflare clearance. Its checkout has no `LICENSE` file; do not run its remote fetch features or copy code. Local-only parser behavior was reviewed, not executed.
5. JuliusStein's repository page showed current `main`, 66 commits, JSON/CSV metadata extraction, fixed category pages and a default of 100 pages per category. GitHub did not expose a `LICENSE` file (direct `LICENSE` URL returned 404). The default run is broad crawling, so it was not executed. A shallow clone did not resolve a valid HEAD in this environment.
6. Third-party services API.SH, FetchLayer, and Apify advertise MakerWorld metadata and, in some cases, profile print time/weight/colors. These are provider documentation/marketing claims, not a permission grant from MakerWorld or rights to use creator models. All require API keys or accounts for live calls; no authorized key was available, and no call/account/paid operation was made. API.SH terms say facts from responses can be stored but copyrighted images/descriptions are not licensed and large-scale copying may be restricted; its privacy terms retain response copies and may archive them to enrich its own data unless the account opts out. FetchLayer's current general ToS is framed around Reddit despite MakerWorld product docs; it places downstream rights/legal compliance on the user and says not to bypass access controls. Apify's named Actor says it can rotate proxy IPs after blocks, which is explicitly outside this task's boundaries.
7. Prusa documents a user-facing Printables integration in PrusaSlicer, including search and local file open/download. That proves a client workflow, not a public bulk API or commercial rights. No bulk API permission was established.
8. A local-only adapter PoC was implemented and run against the repository CSV plus synthetic STL/3MF fixtures. A synthetic cube was then passed to the existing QD18 path once runtime dependencies were installed in a disposable `/tmp` venv (result in `PIPELINE-TEST.md`).

## Access log

| Target | Request/result | Scope / decision |
|---|---|---|
| `https://makerworld.com.cn/robots.txt` | HTTP 200, 278 bytes; disallows `/policies` | Read only; used as a boundary signal, not as permission |
| `https://makerworld.com/robots.txt` | Response was MakerWorld HTML app, not robots directives | No further requests |
| MakerWorld global/CN user agreement pages | HTTP 403 | BLOCKED; no bypass |
| OpenBambuAPI endpoint paths | Documentation/repository audit only | NOT TESTED; undocumented authenticated endpoints |
| API.SH / FetchLayer / Apify | Provider docs only | NOT TESTED; key/account and source authorization absent |
| `mw_archive_py`, `makerworld-scraper` remote runs | Not executed | BLOCKED by permission uncertainty and/or access method |

No page contents, cached responses, or provider examples are represented as a real MakerWorld API response.
