# API and source feasibility

## Official MakerWorld access — BLOCKED

No public developer API, API key application, OAuth flow, official model search/detail/download API documentation, or public data export was verified in accessible official sources. MakerWorld terms pages returned HTTP 403; the CN robots file disallows `/policies`. This study did not infer permission from an endpoint's existence. The user can resolve this gate by supplying written platform authorization or an official contact/contract and a permitted endpoint spec. No enterprise application was submitted.

## OpenBambuAPI — NOT OFFICIAL / NOT TESTED

[`cloud-makerworld.md`](https://github.com/Doridian/OpenBambuAPI/blob/main/cloud-makerworld.md) says it reverse-engineers Bambu Handy 3.x traffic and describes undocumented `/v1/design-service/...` routes requiring a Bearer JWT. It includes model details, instance/profile download and favorites, but does not document a public developer grant. The project repository uses GNU Free Documentation License 1.3 for docs; that license does not authorize access to Bambu services or third-party model rights. No calls made.

## Third-party APIs — feature claims, authorization and runtime unverified

| Provider | Provider-claimed fields/cost | Result |
|---|---|---|
| [API.SH MakerWorld API](https://api.sh/makerworld-api) | Search/detail, profile metadata; docs claim $1/1,000 monthly-plan credits and $2/1,000 pay-as-you-go, 1,000 free credits/month; no model file download | No account/key. API.SH terms say factual fields may be stored/reused, but grant no copyright in images/descriptions; systematic large-scale copying may be legally restricted. Its privacy page says responses are logged/retained and can be archived to enrich its dataset unless opted out. Source-site authorization and model rights unresolved. |
| [FetchLayer](https://fetchlayer.dev/documentation/makerworld) | Search/detail, license field, file manifest, profile time/weight; docs list $1.99/1,000 pay-as-you-go, plans from $25/mo, 30 free requests | No account/key. Provider disclaims MakerWorld affiliation. Its ToS says user must assess platform/IP/data law and prohibits bypassing access controls, but current ToS text is Reddit-specific rather than MakerWorld-specific; obtain a signed MakerWorld-specific position and data-processing terms before procurement. No creator/model license granted. |
| [Apify Axiom Works Actor](https://apify.com/axiomworks/makerworld-models-scraper) | Community Actor, metadata/license fields; from $2.82/1,000 results; says no file downloads | Not run. Actor README says it can retry blocked sessions on new proxy IPs; that conflicts with this task's no-proxy/no-bypass rule. |

Provider prices are time-sensitive published claims, not a quote or test. We made no API request or account. API.SH's current terms/policy are a material data-retention concern for a long-lived catalog: response copies may be archived and reused by API.SH, with opt-out requiring a request. API.SH terms distinguish reusable facts from copyrighted expression and do not give content rights. FetchLayer terms place downstream legal responsibility on the caller; its current terms page is written largely around Reddit and must not be assumed to settle MakerWorld-specific access. API.SH says its API lacks actual file downloads; FetchLayer docs describe file manifests but not a model-file download right; Apify says it does not download files.

## Alternatives

Prusa's official docs say PrusaSlicer can search Printables and download STL/3MF to a local computer: [Printables in PrusaSlicer](https://help.prusa3d.com/article/printables-in-prusaslicer_822448). This is a human-operated UI feature, not proof of a bulk API or business/reward license. Thingiverse and Cults are also listed as PrusaSlicer supported UI sources in the [official downloader article](https://help.prusa3d.com/article/opening-models-in-prusaslicer-from-supported-websites_399198). No automated alternative passed both access and rights gates in this run.
