# P2S Remote Control V0.1

Two small Cloudflare Workers share one isolated D1 database. `admin` serves the Access-authenticated operator page and writes only `light/on|off` commands. `device` accepts only an Access Service Token from the store Gateway, atomically claims commands, stores filtered heartbeats, and accepts one terminal result. There is no arbitrary MQTT or G-code API.

Both Wrangler configs start with `workers_dev` and `preview_urls` disabled. Application handlers also fail closed unless their exact Cloudflare Access audience and role are present. Keep both flags disabled until each Worker has its own Worker-level Access policy; enabling them later exposes only the Worker URL, which Access protects across all of its domains. The Access API requires Zero Trust permissions that the current Wrangler OAuth session does not have.

## Cloudflare setup blockers found

- Wrangler 4.157.0 is available in the local npm cache and is authenticated to the `lloyd` account.
- That account already has the maximum 10 D1 databases. Creating `taiyue-p2s-test` was rejected. Existing databases were not deleted or reused because they may belong to other projects.
- The Wrangler OAuth session has Workers and D1 permissions but no Access application/service-token permission. Do not substitute an account-wide API token. Use the Cloudflare dashboard or authorize a narrowly scoped credential for Access applications and service tokens.

Until an isolated D1 slot and both Access policies exist, do not enable either public `workers.dev` route or Gateway remote polling.

## Provision and protect

1. In the `lloyd` account, free a D1 slot through normal account administration or raise the account limit. Keep all existing databases intact. Then run `wrangler d1 create taiyue-p2s-test` and copy the returned ID into both `wrangler.jsonc` files.
2. Apply the schema: `npm run db:migrate`.
3. Deploy both Workers while their `workers_dev` and `preview_urls` flags remain `false`: `npm run deploy:admin` and `npm run deploy:device`. These deployments have no public route.
4. In **Workers & Pages → each Worker → Access**, create Worker-level policies covering production traffic (and previews if enabled):
   - Admin: an Allow policy for the one approved administrator email. Do not add broad account/group policies.
   - Device: a Service Auth policy for a newly created, dedicated Gateway Service Token only. Do not add an email login policy.
5. Copy each app's Access audience into its matching Worker variable (`ADMIN_ACCESS_AUD`, `DEVICE_ACCESS_AUD`). Set `ADMIN_EMAILS` to the explicit comma-separated admin allowlist. Set `DEVICE_SERVICE_TOKEN_ID` to that dedicated token's Client ID. Keep all three empty until policies are actually active; empty values deny requests.
6. In the dashboard, verify each Worker-level Access policy is active: unauthenticated requests are denied; the approved Admin identity is allowed only to Admin; the dedicated service token is allowed only to Device; all cross-role requests are denied. The handlers independently require the matching Access audience and identity.
7. Only after those checks, set `workers_dev=true` for both Workers and leave `preview_urls=false`; deploy again. Worker-level Access protects the `workers.dev` route. Do not add a route, custom hostname, preview URL, or alternate worker entry point without confirming equivalent Access protection.
8. Store the Device Worker's HTTPS `workers.dev` URL and the dedicated Service Token pair only in the store Mac's local environment:

   ```sh
   export P2S_REMOTE_CONTROL_ENABLED=true
   export P2S_DEVICE_WORKER_URL='https://<device-worker>.<workers-subdomain>.workers.dev'
   export P2S_DEVICE_ACCESS_CLIENT_ID='…'
   export P2S_DEVICE_ACCESS_CLIENT_SECRET='…'
   export P2S_REMOTE_DEVICE_ID='p2s-main'
   ```

   Start the existing Gateway in that same shell. It rejects non-HTTPS or non-`workers.dev` URLs, uses the Access Service Token headers, refuses redirects, heartbeats and polls every five seconds, and executes no command more than once. Leave `P2S_LIGHT_CONTROL_MODE` unset; local test control and remote polling cannot be enabled together.

## Local checks

```sh
npm install
npm run db:migrate:local
npm run check
```

`wrangler.jsonc` database IDs are deliberately placeholders until an isolated D1 database can be created. No production database, order system, or website is used by this test stack.
