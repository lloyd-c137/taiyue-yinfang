# TAIYUE CONSOLE

The platform console uses its own `TECH_OWNER` account and `__Host-ty_tech_sid` session. It does not change the existing STUDENT, TEACHER, or ADMIN roles.

## Local preview

Apply the D1 migration and start the existing API + web app:

```sh
pnpm db:migrate:local
pnpm dev
```

In another terminal, initialize one owner in local D1:

```sh
pnpm tech:owner -- --local
```

The username is visible and the password is entered without terminal echo. The bootstrap command verifies Wrangler and the selected D1 database before prompting, inserts a new owner only, and refuses to overwrite an existing login. It writes only the password hash to a mode-0600 temporary SQL file outside the repository and deletes that file when it exits.

## Staging owner

Apply migrations, then create an owner in the existing staging D1 database:

```sh
pnpm --filter @taiyue/api exec wrangler d1 migrations apply DB --remote --env staging
pnpm tech:owner
```

For the production D1 binding, use `pnpm tech:owner -- --production` only after the production database ID in `apps/api/wrangler.jsonc` is configured and verified. This command creates an account; it does not deploy a Worker or open a route.

## Routes

- `/tech` — platform overview
- `/tech/devices/:id` — printer status and verified low-risk light controls
- `/tech/data` — paginated, read-only data explorer

The console is served by the existing React app and uses `/api/v1/tech/*`. Only explicitly listed tables and columns are queryable. Unimplemented console sections remain marked as not configured. Device diagnostics show `NOT TESTED` when the Gateway does not provide a live probe.

The light command path is restricted to `on` and `off`, rechecks fresh telemetry and idle state in both the API and local Gateway, requires a same-origin authenticated session, writes an audit entry, and does not automatically resend a command with unknown outcome. No printer action is run by the owner bootstrap or UI build.
