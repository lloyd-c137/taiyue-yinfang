import http from 'node:http';
import { P2SClient } from './client.mjs';

const { P2S_IP: host, P2S_SERIAL: serial, P2S_ACCESS_CODE: accessCode } = process.env;
if (!host || !serial || !accessCode) {
  console.error('Set P2S_IP, P2S_SERIAL, and P2S_ACCESS_CODE before starting the gateway.');
  process.exit(2);
}

const client = new P2SClient({ host, serial, accessCode });
let closing = false;
let server;
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

try {
  await client.connect();
} catch (error) {
  console.error(`Initial P2S connection failed (${error.category || 'PROTOCOL'}); retrying with backoff.`);
}
while (!closing) {
  try {
    await client.waitForStatus(30_000);
    break;
  } catch (error) {
    if (error.code !== 'TELEMETRY_TIMEOUT') throw error;
  }
}
if (closing) process.exit(0);

server = http.createServer((request, response) => {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  const status = client.getStatus();
  if (request.method !== 'GET') {
    response.writeHead(405).end(JSON.stringify({ error: 'method_not_allowed' }));
  } else if (request.url === '/health') {
    response.writeHead(200).end(JSON.stringify({
      service: 'ok',
      printerConnected: status.online,
      telemetryFresh: !status.stale,
      lastUpdate: status.updatedAt,
    }));
  } else if (request.url === '/printer/status') {
    response.writeHead(200).end(JSON.stringify(status));
  } else {
    response.writeHead(404).end(JSON.stringify({ error: 'not_found' }));
  }
});

server.listen(8787, '127.0.0.1', () => {
  console.log('P2S Gateway listening on http://127.0.0.1:8787');
});

async function shutdown() {
  if (closing) return;
  closing = true;
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  await client.disconnect();
  process.exit(0);
}
