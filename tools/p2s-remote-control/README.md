# P2S Remote Control V0.1

Two small Cloudflare Workers share one isolated D1 database. `admin` serves the Access-authenticated operator page and writes only `light/on|off` commands. `device` accepts only an Access Service Token from the store Gateway, atomically claims commands, stores filtered heartbeats, and accepts one terminal result. There is no arbitrary MQTT or G-code API.

Both Wrangler configs start with `workers_dev` and `preview_urls` disabled. Application handlers also fail closed unless their exact Cloudflare Access audience and role are present. Keep both flags disabled until each Worker has its own Worker-level Access policy; enabling them later exposes only the Worker URL, which Access protects across all of its domains. The Access API requires Zero Trust permissions that the current Wrangler OAuth session does not have.

## Current Cloudflare state

- Wrangler 4.157.0 is available in the local npm cache and is authenticated to the `lloyd` account.
- Isolated D1 `taiyue-p2s-test` was created in APAC and migration `0001_init.sql` was applied and verified. Its binding ID is in both Wrangler configs.
- Both Workers are deployed, but `workers_dev=false` and `preview_urls=false`; neither has a public route.
- The Wrangler OAuth session has Workers and D1 permissions but no `Access: Apps and Policies` or `Access: Service Tokens` permission. Do not substitute an account-wide API token. For CLI setup, create an account-scoped token limited to `Access: Apps and Policies Read/Edit` and `Access: Service Tokens Read/Write`; otherwise configure the policies in the Cloudflare dashboard.
- `ADMIN_EMAILS`, both Access audiences, and the expected Device Service Token ID remain blank, so the application handlers fail closed. Remote Gateway polling remains disabled.

Do not enable either public `workers.dev` route or Gateway polling until both Access policies and the matching application variables are configured and verified.

## Provision and protect

1. The test D1 already exists. For a fresh account, create `taiyue-p2s-test`, set its ID in both Wrangler configs, then apply the schema with `npm run db:migrate`.
2. Both Workers are already deployed without routes. For a fresh setup, deploy them while `workers_dev` and `preview_urls` remain `false`: `npm run deploy:admin` and `npm run deploy:device`.
3. In **Workers & Pages → each Worker → Access**, create Worker-level policies before enabling a route:
   - Admin: an Allow policy for the one approved administrator email. Do not add broad account/group policies.
   - Device: a Service Auth policy for a newly created, dedicated Gateway Service Token only. Do not add an email login policy.
   - If automating with an API token, scope it only to the `lloyd` account and the Access permissions above. Keep it local and never commit it.
4. Copy each app's Access audience into its matching Worker variable (`ADMIN_ACCESS_AUD`, `DEVICE_ACCESS_AUD`). Set `ADMIN_EMAILS` to the explicitly approved admin email. Set `DEVICE_SERVICE_TOKEN_ID` to the dedicated token's Client ID. Unset values deny requests.
5. In the dashboard, verify each Worker-level Access policy is active: unauthenticated requests are denied; the approved Admin identity is allowed only to Admin; the dedicated service token is allowed only to Device; all cross-role requests are denied. The handlers independently require the matching Access audience and identity.
6. Only after those checks, set `workers_dev=true` for both Workers and leave `preview_urls=false`; deploy again. Worker-level Access protects the `workers.dev` route. Do not add a route, custom hostname, preview URL, or alternate worker entry point without confirming equivalent Access protection.
7. Store the Device Worker's HTTPS `workers.dev` URL and the dedicated Service Token pair only in the store Mac's local environment:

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

The D1 ID is specific to this isolated test database. No production database, order system, or website is used by this test stack.
