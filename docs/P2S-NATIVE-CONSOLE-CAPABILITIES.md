# P2S native console capability matrix

Scope: LAN-mode Bambu Lab P2S through the authenticated Tech Console, StoreHub, and the local Node Connector. `Verified` means the operation was observed on the connected device in this development session. `Implemented` alone is not a hardware acceptance result.

| Capability | Interface | Preconditions / safety | ACK or confirmation | Current result |
| --- | --- | --- | --- | --- |
| Live status and temperatures | MQTTs report subscription and deltas | Valid Bambu CA chain, serial identity, LAN code, fresh report | Fresh report timestamp and telemetry snapshot | Verified live in local console |
| Chamber light | MQTT `system.ledctrl` | TECH_OWNER, fresh telemetry, no active platform task, idle/finished device state | Matching MQTT command result plus later light telemetry | Existing guarded implementation; no command run in this session |
| Device file listing | Implicit FTPS 990 | TECH_OWNER, online assigned Gateway, fresh telemetry, FTPS probe passed within 5 minutes | Correlated file operation result | Verified; authenticated directory read returned no visible files |
| Upload sliced/raw files | Browser → API → R2 stream → Connector → FTPS | `.gcode.3mf`, `.3mf`, `.stl`; 90 MiB cap; safe operation-scoped name; checksum and remote RETR verification | Uploaded byte count, remote size and SHA-256 | Implemented, not hardware-tested |
| Download / delete device files | FTPS | Not implemented; deletion must be restricted to safe, user-owned files | N/A | Not implemented |
| Parse 3MF / preview / plate selection / AMS mapping | 3MF metadata | Exact `slice_info.config` material mapping required | Parsed and validated file metadata | Not implemented |
| Start print | MQTT `print.project_file` | PRINT_READY, file and plate validation, complete AMS mapping, explicit onsite supervision | Device result plus observed new PRINTING telemetry | Not implemented; production print gate remains closed |
| Pause / resume / stop | MQTT print commands | Active task ownership and state checks; stop is non-retryable | Matching command ACK and telemetry transition | Not implemented |
| Speed profiles | MQTT print speed command | Active task; only four enumerated profiles | ACK and telemetry speed level | Not implemented |
| AMS readout | MQTT telemetry | Only render device-reported AMS records | Current AMS telemetry | No AMS records reported in the observed snapshot |
| AMS mutation / filament handling / drying | MQTT | Model/material/power checks and hardware validation required | Device ACK plus AMS state transition | Not implemented |
| Camera stream | RTSPS 322 → browser media transport | Authenticated local proxy/remux; no LAN URL or access code to browser | Decodable live frames | Not implemented; telemetry only reports whether a camera URL exists |
| Fan / airduct / temperature / motion / extrusion | MQTT | Typed whitelist, device/hardware constraints, separate onsite validation | ACK and corresponding telemetry | Read-only telemetry only where reported; controls not implemented |

## Implementation notes

- MQTT delta objects are recursively merged; arrays replace their prior snapshot. Omitted fields retain prior values. Field metadata tracks the report key, source, type and observed time.
- `pushall` is sent on initial connection and rate-limited to one request per five minutes. Stale telemetry is not represented as online.
- FTPS uses implicit TLS, Bambu CA validation, serial identity checking and the library's TLS session reuse for passive data connections. PASV hosts are not trusted from the device response.
- Upload failures are operation-scoped, non-retried and cleaned up on the cloud staging bucket. An unknown upload result is surfaced as UNKNOWN and is not replayed.
- The Connector has no generic MQTT publish or G-code endpoint. Unsupported controls remain unavailable until protocol and hardware validation exists.
