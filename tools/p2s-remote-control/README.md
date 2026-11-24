# P2S Remote Control V0.1

Two Workers and one isolated D1 database support the single P2S test device. Admin serves a username/password login page and accepts only `light/on|off`; Device accepts only a dedicated 256-bit Gateway bearer token. Cloudflare Access is not used per the operator's instruction.

Admin login reads a PBKDF2 password verifier from D1, then creates a random 256-bit Session Token. D1 stores only the session token's SHA-256 hash for 12 hours. The browser receives it only in an `HttpOnly; Secure; SameSite=Strict` cookie. All panel and Admin API requests require a live D1 session; `/api/logout` revokes it server-side. The login and session store fail closed if their D1 checks fail.

The Gateway Worker reads only a SHA-256 hash of its bearer token from D1. Its plaintext 256-bit token lives only in the ignored, mode-0600 local Gateway file. No password or token is stored in Worker variables or Secrets.

Both Wrangler configs set `workers_dev=false` and `preview_urls=false`; keep those defaults through credential setup and deployment.

## Current Cloudflare state

- Isolated D1 `taiyue-p2s-test` exists in APAC, and migration `0001_init.sql` is applied.
- Migration `0002_admin_sessions.sql` adds only the Admin session table and expiry index; it is applied to the isolated D1 database.
- Migration `0003_app_credentials.sql` adds a single-row credential table; it is applied to the isolated D1 database.
- Both Workers are deployed, with no `workers.dev` or preview route enabled.
- No Admin password verifier or Gateway token hash is currently configured. Remote Gateway polling remains disabled.

## Configure database credentials (routes stay off)

From the repository root:

```sh
npm --prefix tools/p2s-remote-control install
npm --prefix tools/p2s-remote-control run configure:credentials
```

The command checks Node, Wrangler authorization, the D1 schema, disabled routes, and Git ignore status before prompting for the Admin username and hidden password. It writes a salted PBKDF2 verifier and SHA-256 Gateway token hash to the singleton D1 row. A random 256-bit Gateway token is stored only in the ignored local file with mode `0600`. The temporary SQL file is mode `0600` and removed when the operation ends.

If the database write fails after the local token file is created, the file is retained. The D1 insert is atomic and refuses to overwrite an existing credential row. Continue with:

```sh
npm --prefix tools/p2s-remote-control run resume:credentials
```

Resume reads the existing local token and attempts the insert only if the credential row is still absent. It does not rotate credentials. If D1 already contains credentials but the local token file is missing, stop and reconcile them manually.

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

This performs JavaScript syntax checks and focused auth/setup smoke tests. It does not configure credentials, enable a public route, enable remote polling, or operate the printer.
