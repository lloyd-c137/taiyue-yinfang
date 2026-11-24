# P2S LAN Connector

`pnpm dev:lan` starts (or reuses) the local API and Tech Console, then starts the Node.js LAN Connector. The normal flow is: open `/tech/devices/new`, enter the P2S IP, serial, and LAN access code, then click **Connect Printer** once. No extra Gateway setup, terminal credential entry, or Python Gateway is used.

The Connector listens only on `127.0.0.1:8788`. The authenticated Tech Console obtains a one-time ephemeral public-key challenge from this local service. The Worker verifies the TECH_OWNER session, stores the P2S credential encrypted in D1, creates or reuses the Gateway identity, and returns its Gateway token sealed to that ephemeral key. The browser only relays the sealed envelope; it never receives the plaintext Gateway token. The Connector keeps its Gateway token only in process memory and connects outbound to the existing `/gateway/connect` StoreHub protocol. A non-secret Connector ID is stored under `~/.config/taiyue-p2s/` so subsequent connections reuse the same Gateway record.

The local bootstrap endpoint permits only the exact localhost Tech Console origin. It is not a public registration route. Worker mutations still require the normal TECH_OWNER session and same-origin CSRF checks. MQTT keeps the Bambu CA chain and exact device serial identity validation enabled.

The configured non-RFC1918 address `172.10.19.69` is allowed only as an exact local development target. `apps/api/.dev.vars` must contain `P2S_ALLOWED_PUBLIC_IPS=172.10.19.69`, and the Connector independently defaults to the same exact IP. Do not add a wildcard or network range.

```sh
pnpm install
pnpm dev:lan
```

The `start` script remains a separate read-only MQTT connection check. The Node Connector supports status, diagnostics, and the previously verified chamber light operation only; it does not expose arbitrary MQTT payloads or implement print, motion, or heat controls.
