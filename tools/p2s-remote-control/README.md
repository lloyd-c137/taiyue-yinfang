# P2S Remote Control V0.1

The test stack uses two Workers and one isolated D1 database. The Admin Worker accepts only a browser Basic Auth login and creates `light/on|off` commands. The Device Worker accepts only a dedicated 256-bit Gateway bearer token. Both routes stay disabled until `npm run configure:secrets` stores the secrets and deploys them with `workers.dev` enabled. Preview URLs remain disabled.

Cloudflare Access is not used, per the current operator instruction. Admin auth uses a PBKDF2-SHA256 password verifier in a Worker Secret; failed logins are rate-limited in D1. The device bearer is randomly generated, stored as a Worker Secret and in a local mode-0600 ignored file. Neither credential is committed or printed.

## Current Cloudflare state

- Isolated D1 `taiyue-p2s-test` exists in APAC, and migration `0001_init.sql` is applied.
- Admin and Device Workers are deployed with their `workers.dev` and preview routes disabled.
- Worker code now requires configured Admin password and Gateway token. Gateway remote polling remains disabled.

## Enable the isolated test endpoints

From this directory on the store Mac, run:

```sh
npm install
npm run configure:secrets
```

Enter the Admin password twice at the hidden prompts. The command derives a salted PBKDF2 verifier, creates a random Gateway token, sends both to Wrangler through stdin, writes the Gateway token to `../p2s-connection/.env.remote-control` with mode `0600`, then enables and deploys both Worker routes. Save the Admin and Device `workers.dev` URLs printed by Wrangler. The Admin page uses the browser's native Basic Auth prompt with the configured username `taiyue2026`.

After deployment, on the store Mac:

```sh
cd ../p2s-connection
set -a
source .env.remote-control
set +a
export P2S_REMOTE_CONTROL_ENABLED=true
export P2S_DEVICE_WORKER_URL='https://<device-worker>.<workers-subdomain>.workers.dev'
npm start
```

Keep the Gateway URL HTTPS and use the exact Device Worker URL. The Gateway remains bound to `127.0.0.1:8787`; it heartbeats and polls every five seconds, validates the light-only command, and never retries a result whose execution is uncertain. The local token file is covered by the repository `.gitignore`; do not copy it into chat or GitHub.

## Safety and API

- Admin routes: `/`, `GET /api/status`, `POST /api/commands`, `GET /api/commands/:id`, and the explicit physical-confirmation endpoint.
- Device routes: `GET /api/device/commands/next`, `POST /api/device/commands/:id/result`, `POST /api/device/heartbeat`.
- Only the explicit light `on`/`off` command is accepted. There is no arbitrary MQTT/G-code endpoint.
- D1 serializes command claiming and records transitions. Expired commands are not executed; uncertain results are not retried.
- No printer LAN ports are exposed. No orders, production database, or production site are used.

## Checks

```sh
npm run check
```

The check verifies JavaScript syntax only. Real Worker authentication, Gateway polling, and remote printer execution must be verified after local secret setup; successful Worker deployment or MQTT publish alone does not prove physical execution.
