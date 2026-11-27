# P2S LAN Connector (unified TECH)

This branch integrates the Node Connector with the unified TECH account and printer workflows. It does not restore the legacy `TECH_OWNER` login, a separate console, or the old browser-callable `/slice` endpoint.

## Available software paths

- Pair a local Gateway from the authenticated TECH console.
- Run the Bambu Studio slicing CLI through the signed local-slicing job flow.
- Use same-store printer diagnostics and guarded FTPS file operations from `/tech/printers`.
- Use supervised trial controls only after the TECH checks, current telemetry, file and explicit onsite confirmations pass.

Ordinary orders stay in the main task and points state machine. Local slicing does not create orders or send print commands. A successful software test does not establish device or print-quality acceptance.

## Local development

From the repository root, run `pnpm dev:lan`. The helper starts the local API, web console and Node Connector when they are not already available. Pair the Gateway from the unified TECH console; the Connector bootstrap endpoint is bound to `127.0.0.1` and accepts requests only from the configured exact localhost console origin.

Printer LAN access is denied unless an operator explicitly configures `TAIYUE_P2S_ALLOWED_IPS` for the Connector process. No printer IP is supplied by default. Keep this allowlist limited to the authorized device; do not copy historic IP values from old local scripts. Device access codes remain in the encrypted API-managed printer record and are not stored in this allowlist.

`pnpm --dir tools/p2s-connection check` checks the Connector JavaScript syntax. `pnpm test:tech-local-slicing-e2e` exercises the isolated signed Worker-to-Connector slicing path. Device diagnostics, successful FTPS operations, a supervised trial, speed-control confirmation and physical print quality still require separate authorized hardware acceptance.
