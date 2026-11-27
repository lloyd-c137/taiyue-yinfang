#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile, chmod } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const api = path.join(root, 'apps/api');
const temporary = await mkdtemp(path.join(os.tmpdir(), 'taiyue-tech-pbkdf-worker-'));
await chmod(temporary, 0o700);
let child;

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

try {
  await writeFile(path.join(temporary, 'crypto.ts'), await readFile(path.join(api, 'src/lib/crypto.ts')));
  await writeFile(path.join(temporary, 'worker.mjs'), `
    import { verifyPassword } from './crypto.ts';
    export default { async fetch() {
      const password = 'synthetic-legacy-password';
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
      const bits = new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:210000}, key, 256));
      const b64 = (bytes) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''));
      return Response.json({ correct: await verifyPassword(password,b64(bits),b64(salt),210000), wrong: await verifyPassword(password+'x',b64(bits),b64(salt),210000) });
    } };
  `);
  const wranglerConfig = JSON.parse(await readFile(path.join(api, 'wrangler.jsonc'), 'utf8').then((s) => s.replace(/^[ \t]*\/\/.*$/gm, '')));
  const port = await freePort();
  const wrangler = path.join(api, 'node_modules/.bin/wrangler');
  child = spawn(wrangler, ['dev', path.join(temporary, 'worker.mjs'), '--local', '--port', String(port), '--compatibility-date', wranglerConfig.compatibility_date], {
    cwd: temporary, env: { PATH: process.env.PATH ?? '', HOME: os.homedir(), TMPDIR: os.tmpdir(), LANG: 'en_US.UTF-8' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-4000); });
  const startedAt = Date.now();
  let response;
  while (Date.now() - startedAt < 30_000) {
    if (child.exitCode !== null) throw new Error(`Wrangler exited before readiness: ${stderr}`);
    try { response = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1000) }); break; }
    catch { await new Promise((resolve) => setTimeout(resolve, 150)); }
  }
  if (!response) throw new Error(`Wrangler did not become ready: ${stderr}`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { correct: true, wrong: false });
  console.log('PASS: main verifyPassword accepts a synthetic legacy 210,000-iteration PBKDF2 hash in local workerd and rejects a wrong password.');
} finally {
  if (child && child.exitCode === null) {
    child.kill('SIGTERM');
    await new Promise((resolve) => child.once('close', resolve));
  }
  await rm(temporary, { recursive: true, force: true });
}
