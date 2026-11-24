import { P2SClient, probeTcp, verifyTls } from './client.mjs';
import { getP2SConfig } from './config.mjs';

const output = {
  network: 'NOT_TESTED', mqttPort: 'NOT_TESTED', ftpsPort: 'NOT_TESTED', tls: 'NOT_TESTED', identity: 'NOT_TESTED',
  auth: 'NOT_TESTED', subscribe: 'NOT_TESTED', telemetry: 'NOT_TESTED',
};
let fingerprint = 'UNAVAILABLE';
let status = null;
let reason = '';
let client;
const timeoutMs = Math.min(30_000, Math.max(5_000, Number(process.env.P2S_TIMEOUT_MS) || 12_000));

try {
  const config = await getP2SConfig();
  const [mqttTcp, ftpsTcp] = await Promise.all([
    probeTcp(config.host, 8883), probeTcp(config.host, 990),
  ]);
  output.mqttPort = mqttTcp.ok ? 'PASS' : mqttTcp.reason;
  output.ftpsPort = ftpsTcp.ok ? 'PASS' : ftpsTcp.reason;
  output.network = mqttTcp.ok || ftpsTcp.ok ? 'PASS' : 'FAIL';
  if (!mqttTcp.ok) reason = `MQTT TCP ${mqttTcp.reason}`;

  if (mqttTcp.ok) {
    const tlsResult = await verifyTls(config.host, config.serial);
    output.tls = tlsResult.ok ? 'PASS' : 'FAIL';
    output.identity = tlsResult.identityMatched === true ? 'PASS' : tlsResult.identityMatched === false ? 'FAIL' : 'NOT_TESTED';
    fingerprint = tlsResult.fingerprint || 'UNAVAILABLE';
    if (!tlsResult.ok) reason = `TLS ${tlsResult.reason}`;
    if (tlsResult.ok) {
      client = new P2SClient(config);
      try {
        await client.connect();
        output.auth = client.isConnected ? 'PASS' : 'FAIL';
        output.subscribe = client.isSubscribed ? 'PASS' : 'FAIL';
        status = await client.waitForStatus(timeoutMs);
        output.telemetry = 'PASS';
      } catch (error) {
        output.auth = client.isConnected ? 'PASS' : 'FAIL';
        output.subscribe = client.isSubscribed ? 'PASS' : 'FAIL';
        reason = `MQTT ${error.category || error.code || 'PROTOCOL'}${error.code === 'TELEMETRY_TIMEOUT' ? ': no status message received' : ''}`;
      }
    }
  }
} catch (error) {
  reason = error.message;
} finally {
  if (client) await client.disconnect();
}

const result = output.telemetry === 'PASS' ? 'CONNECTED' : output.network === 'FAIL' ? 'FAILED' : 'PARTIAL';
const field = (value, suffix = '') => value === null || value === undefined ? 'UNAVAILABLE' : `${value}${suffix}`;
console.log(`P2S CONNECTION TEST\n\nNetwork:         ${output.network}\nMQTT Port:       ${output.mqttPort}\nFTPS Port:       ${output.ftpsPort}\nTLS Handshake:   ${output.tls}\nTLS Identity:    ${output.identity}\nTLS SHA-256:     ${fingerprint}\nMQTT Auth:       ${output.auth}\nMQTT Subscribe:  ${output.subscribe}\nTelemetry:       ${output.telemetry}\n\nPrinter State:   ${status?.deviceState ?? 'UNAVAILABLE'}\nNozzle Temp:     ${field(status?.nozzleTemperatureC, ' °C')}\nBed Temp:        ${field(status?.bedTemperatureC, ' °C')}\nProgress:        ${field(status?.progressPercent, '%')}\nRemaining:       ${field(status?.remainingMinutes, ' min')}\nError Code:      ${status?.errorCode ?? 'UNAVAILABLE'}\nLast Update:     ${status?.updatedAt ?? 'UNAVAILABLE'}\n\nRESULT: ${result}${reason ? `\nReason: ${reason}` : ''}`);
if (result !== 'CONNECTED') process.exitCode = 1;
