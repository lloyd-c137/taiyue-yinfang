import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import process from 'node:process';

const root = new URL('../../', import.meta.url).pathname;
const devVars = await readFile(`${root}apps/api/.dev.vars`, 'utf8').catch(() => '');
const configuredPrinterIps = process.env.TAIYUE_P2S_ALLOWED_IPS || process.env.P2S_ALLOWED_PUBLIC_IPS ||
  devVars.match(/^P2S_ALLOWED_PUBLIC_IPS=(.*)$/m)?.[1]?.trim().replace(/^['"]|['"]$/g, '') || '172.10.19.69';
const children = new Set();
let stopping = false;

async function responds(url, headers = {}) {
  try { const response = await fetch(url, { headers, signal: AbortSignal.timeout(800) }); return response.ok; } catch { return false; }
}

function start(name, args, env = process.env) {
  const child = spawn('pnpm', args, { cwd: root, env, stdio: 'inherit' });
  children.add(child);
  child.once('exit', (code) => {
    children.delete(child);
    if (!stopping && code !== 0) { console.error(`${name} exited (${code ?? 'signal'}); stopping local development services.`); void shutdown(code ?? 1); }
  });
  return child;
}

if (!await responds('http://localhost:8787/api/v1/health')) start('API', ['--filter', '@taiyue/api', 'dev']);

let consoleOrigin;
for (const candidate of ['http://localhost:5174', 'http://localhost:5173']) {
  if (await responds(`${candidate}/tech/devices/new`)) { consoleOrigin = candidate; break; }
}
if (!consoleOrigin) {
  consoleOrigin = 'http://localhost:5174';
  start('Web', ['--filter', '@taiyue/web', 'dev', '--', '--host', 'localhost', '--port', '5174', '--strictPort']);
}

const connectorHeaders = { origin: consoleOrigin, 'x-taiyue-bootstrap': '1' };
if (!await responds('http://localhost:8788/health', connectorHeaders)) {
  start('Node LAN Connector', ['--prefix', 'tools/p2s-connection', 'run', 'gateway-node'], {
    ...process.env,
    TAIYUE_API_URL: process.env.TAIYUE_API_URL || 'http://localhost:8787',
    TAIYUE_P2S_ALLOWED_IPS: configuredPrinterIps,
    TAIYUE_CONSOLE_ORIGIN: consoleOrigin,
  });
}

console.log(`Local P2S stack: ${consoleOrigin} · API http://localhost:8787 · Connector http://localhost:8788`);
if (children.size === 0) process.exit(0);
process.once('SIGINT', () => void shutdown(0));
process.once('SIGTERM', () => void shutdown(0));
await new Promise(() => {});

async function shutdown(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  const deadline = Date.now() + 2500;
  while (children.size && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50));
  for (const child of children) child.kill('SIGKILL');
  process.exit(code);
}
