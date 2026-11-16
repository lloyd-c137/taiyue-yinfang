# P2S native console capability matrix

Scope: LAN-mode Bambu Lab P2S through the authenticated Tech Console, StoreHub, and the local Node Connector. `Verified` means the operation was observed on the connected device in this development session. `Implemented` alone is not a hardware acceptance result.

| Capability | Interface | Preconditions / safety | ACK or confirmation | Current result |
| --- | --- | --- | --- | --- |
| Live status and temperatures | MQTTs report subscription and deltas | Valid Bambu CA chain, serial identity, LAN code, fresh report | Fresh report timestamp and telemetry snapshot | PASS for read-only verification on 2026-11-16: fresh telemetry; device reports previous print failure, nozzle 29°C, bed 23°C |
| Chamber light | MQTT `system.ledctrl` | TECH_OWNER, fresh telemetry, no active platform task, idle/finished device state | Matching MQTT command result plus later light telemetry | Existing guarded implementation; no command run in this session |
| Device file listing | Implicit FTPS 990 | TECH_OWNER, online assigned Gateway, fresh telemetry, FTPS probe passed within 5 minutes | Correlated file operation result | PASS read-only on 2026-11-16 after a fresh FTPS probe; UI returned no visible files, so no name collision was present |
| Upload sliced/raw files | Browser → API → R2 stream → Connector → FTPS | `.gcode.3mf`, `.3mf`, `.stl`; 90 MiB cap; safe operation-scoped name; checksum and remote RETR verification; never overwrite | Uploaded byte count, remote size and downloaded SHA-256 | IMPLEMENTED; real upload NOT_TESTED in this session; requires a suitable file and explicit write authorization |
| Download / delete device files | FTPS | Not implemented; deletion must be restricted to safe, user-owned files | N/A | Not implemented |
| Parse 3MF / preview / plate selection / AMS mapping | ZIP + `Metadata/slice_info.config` | Bounded archive inspection; G-code members required; all project tools mapped, unused tools `-1` | Metadata CRC, plate path, project tool count, material/color/availability checks | IMPLEMENTED with focused synthetic archive tests; no real sliced file inspected in this session |
| Start print (supervised trial) | MQTT `print.project_file` | TECH_OWNER, uploaded and listed file, fresh idle P2S, health/no conflict, plate/nozzle/material mapping, one ≤10 min/10 g object without known warnings, onsite and bed-clear confirmations | Matching MQTT result and fresh telemetry for selected plate/file | IMPLEMENTED; real device trial NOT_TESTED; explicit onsite authorization and suitable test file required |
| Production print | Existing dispatch plus P2S driver | Existing PRINT_READY gate and production checks | Real device result and telemetry | BLOCKED until supervised first-print acceptance; the trial path does not promote PRINT_READY |
| Pause / resume / stop | MQTT print commands | TECH_OWNER, only a Tech Console managed trial, fresh telemetry/state; stop requires confirmation | Matching command ACK plus new telemetry transition | IMPLEMENTED; real device commands NOT_TESTED |
| Speed profiles | MQTT `print_speed` | TECH_OWNER, managed active trial and fresh RUNNING telemetry; enum levels only | ACK and fresh telemetry speed level | IMPLEMENTED; real device commands NOT_TESTED |
| AMS readout | MQTT telemetry | Only render device-reported AMS records | Current AMS telemetry | NOT_TESTED for a new AMS fetch; current UI reports that no AMS data has been read |
| AMS mutation / filament handling / drying | MQTT | Model/material/power checks and hardware validation required | Device ACK plus AMS state transition | Not implemented |
| Camera stream | RTSPS 322 → browser media transport | Authenticated local proxy/remux; no LAN URL or access code to browser | Decodable live frames | Not implemented; telemetry only reports whether a camera URL exists |
| Fan / airduct / temperature / motion / extrusion | MQTT | Typed whitelist, device/hardware constraints, separate onsite validation | ACK and corresponding telemetry | Read-only telemetry only where reported; controls not implemented |

## Implementation notes

- MQTT delta objects are recursively merged; arrays replace their prior snapshot. Omitted fields retain prior values. Field metadata tracks the report key, source, type and observed time.
- `pushall` is sent on initial connection and rate-limited to one request per five minutes. Stale telemetry is not represented as online.
- FTPS uses implicit TLS, Bambu CA validation, serial identity checking and the library's TLS session reuse for passive data connections. PASV hosts are not trusted from the device response.
- Upload failures are operation-scoped, non-retried and cleaned up on the cloud staging bucket. An unknown upload result is surfaced as UNKNOWN and is not replayed.
- The Connector has no generic MQTT publish or G-code endpoint. Unsupported controls remain unavailable until protocol and hardware validation exists.
- Browser uploads are streamed into a per-operation temporary R2 object, inspected before queueing FTPS, and removed after the Connector result. Uncertain FTPS outcomes are never retried or deleted automatically; refresh the device listing and resolve the operation manually.
- BambuStudio plate metadata uses metadata entries such as `index`, `gcode_file`, `thumbnail_file`, `prediction`, and `filament_maps`; its XML filament IDs are 1-based while the mapping vector is zero-based. See the [BambuStudio 3MF implementation](https://github.com/bambulab/BambuStudio/blob/master/src/libslic3r/Format/bbs_3mf.cpp).
- Tests in this change validate bounded archive parsing and the complete project mapping shape only. They do not claim FTPS upload, MQTT print-start, pause/resume/stop, or a physical print passed on the real P2S.

## On-device acceptance evidence (2026-11-16)

- The authenticated local Tech Console session completed a fresh connection diagnostic: network, Bambu CA/serial identity, MQTT authentication, report subscription, Gateway heartbeat, read-only FTPS probe, and fresh telemetry all reported PASS.
- The printer file page showed no visible files after the fresh probe. No device file was changed or uploaded.
- The current printer snapshot reports the previous print job failed; AMS has not supplied readable records. No print-start or control command was sent.
- Official Bambu Studio installation and slicing were skipped at the user's direction. Therefore there is no sliced test artifact to upload, inspect for plate/material mapping, or use for a supervised trial.
- Web upload, remote file size/hash verification, AMS mapping on a real sliced file, print start, physical observation, and pause/resume/stop/speed controls remain NOT_TESTED.
