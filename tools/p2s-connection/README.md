# P2S local read-only connection test

Requires Node.js 20+. Uses the local MQTT broker only; it publishes the documented read-only `pushing.pushall` status request. It does not upload files or send print/control commands.

Set `P2S_IP`, `P2S_ACCESS_CODE`, and `P2S_SERIAL` in the shell. If credentials are missing, `npm start` prompts for them locally and hides access-code input. Do not commit credentials. The serial number is also used as TLS server name. TLS chain and name validation stay enabled using the public printer CA bundle from [Bambu Studio](https://github.com/bambulab/BambuStudio/blob/master/resources/cert/printer.cer).

```sh
npm --prefix tools/p2s-connection install
npm --prefix tools/p2s-connection start
```

`npm --prefix tools/p2s-connection run gateway` prompts locally for missing values, hides access-code input, and starts the read-only HTTP service only after fresh real telemetry arrives. It binds only to `127.0.0.1:8787`, with `GET /health` and `GET /printer/status`. The service never prints credentials, serial number, or raw MQTT messages.

The optional environment-variable form is also safe for zsh history:

```zsh
export P2S_IP=172.10.19.21
read -r 'P2S_SERIAL?P2S serial: '; export P2S_SERIAL
read -s 'P2S_ACCESS_CODE?LAN access code (hidden): '; export P2S_ACCESS_CODE; echo
npm --prefix tools/p2s-connection run gateway
```
