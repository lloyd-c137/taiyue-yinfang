# P2S Remote Control V0.1

Two Workers and one isolated D1 database support the single P2S test device. Admin serves a username/password login page and accepts only `light/on|off`; Device accepts only a dedicated 256-bit Gateway bearer token. Cloudflare Access is not used per the operator's instruction.

Admin login verifies the configured PBKDF2 password hash, then creates a random 256-bit Session Token. The browser receives it only in an `HttpOnly; Secure; SameSite=Strict` cookie; D1 stores only its SHA-256 hash for 12 hours. All panel and Admin API requests require a live D1 session; `/api/logout` revokes it server-side. The login and session store fail closed if their D1 checks fail.

Both Wrangler configs set `workers_dev=false` and `preview_urls=false`. Keep those defaults while configuring secrets. Cloudflare documents that `wrangler secret put` creates and immediately deploys a Worker version, so the setup command uploads secrets only while these routes are disabled; `workers_dev=false` disables that route on deployment. [Wrangler secret put behavior](https://developers.cloudflare.com/workers/wrangler/commands/workers/), [workers.dev route behavior](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)

## Current Cloudflare state

- Isolated D1 `taiyue-p2s-test` exists in APAC, and migration `0001_init.sql` is applied.
- Migration `0002_admin_sessions.sql` adds only the Admin session table and expiry index; it is applied to the isolated D1 database.
- Both Workers are deployed, with no `workers.dev` or preview route enabled.
- No Admin password verifier or Device token is currently configured. Remote Gateway polling remains disabled.

## Configure secrets (routes stay off)

From the repository root:

```sh
npm --prefix tools/p2s-remote-control install
npm --prefix tools/p2s-remote-control run configure:secrets
```

The command checks Node/npm/Wrangler, both configs, Git ignore status, Cloudflare authorization, deployed Workers, and existing secret names before asking for a hidden Admin password. It creates a salted PBKDF2 verifier and a random Gateway token, then writes each Worker Secret. Wrangler Secret writes deploy a new code version, but the `workers.dev` routes remain disabled because both configs keep `workers_dev=false`. The token file path is resolved from the script location and created with mode `0600`.

If a step fails after the local token file is created, the file is retained and existing Worker secrets are never overwritten. Continue with:

```sh
npm --prefix tools/p2s-remote-control run resume:secrets
```

Resume reads the existing local token, lists configured secret names, and only uploads missing values. It does not rotate credentials. If the local token file is missing or malformed while a Worker secret already exists, stop and reconcile the secret manually; neither command overwrites it.

## Explicitly enable public routes

Only when the onsite operator is ready to expose the authenticated test endpoints, edit both Wrangler configs and change `workers_dev` from `false` to `true`. Keep `preview_urls=false`, then explicitly deploy:

```sh
npm --prefix tools/p2s-remote-control run deploy:admin
npm --prefix tools/p2s-remote-control run deploy:device
```

Use the exact `workers.dev` URLs printed by Wrangler. Admin uses the configured username/password form and a D1-backed Session; Device requires the independent Gateway token. These are public internet endpoints protected by application-level credentials, not Cloudflare Access.

## Start the store Gateway

After the public routes are intentionally enabled, start the remote Gateway using its actual package script (the package's `start` command is the read-only connection check):

```sh
cd tools/p2s-connection
set -a
source .env.remote-control
set +a
export P2S_REMOTE_CONTROL_ENABLED=true
export P2S_DEVICE_WORKER_URL='https://<device-worker>.<workers-subdomain>.workers.dev'
npm run gateway
```

Or from the repository root use `npm --prefix tools/p2s-connection run gateway`. The Gateway remains bound to `127.0.0.1:8787`, polls out to the Device Worker every five seconds, accepts only the light allowlist, and never retries an uncertain hardware result.

## Evidence and physical confirmation

The UI and API keep three evidence items distinct:

- **Device ACK**: response observed by the MQTT client.
- **Telemetry confirmed**: subsequent device telemetry reports the requested light state.
- **Manual observation recorded**: the authenticated operator submits `observed: true` after personally observing the physical change.

Manual observation is an operator statement, not independent sensor or camera verification. The endpoint preserves its current API and DB fields, but the UI labels it as a manual observation and asks the operator to confirm that meaning.

## Safety and checks

- Admin routes: `/`, `GET /api/status`, `POST /api/commands`, `GET /api/commands/:id`, and manual observation recording.
- Device routes: `GET /api/device/commands/next`, `POST /api/device/commands/:id/result`, `POST /api/device/heartbeat`.
- No arbitrary MQTT/G-code API, printer LAN port exposure, order mutation, production database, or production website.
- D1 atomically claims commands; expired and uncertain commands are not automatically re-executed.

```sh
npm --prefix tools/p2s-remote-control run check
```

This performs JavaScript syntax checks and focused auth/setup smoke tests. It does not configure secrets, deploy a public route, enable remote polling, or operate the printer.
