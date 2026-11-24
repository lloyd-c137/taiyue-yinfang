#!/usr/bin/env node
import { randomBytes, randomUUID, pbkdf2Sync } from 'node:crypto';
import { mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import readline from 'node:readline';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const apiDir = resolve(root, 'apps/api');
const args = process.argv.slice(2);
const env = args.includes('--production') ? 'production' : args.includes('--local') ? 'local' : 'staging';
const db = env === 'production' ? 'taiyue-prod' : env === 'staging' ? 'taiyue-staging' : 'taiyue-dev';
const wrangler = ['exec', 'wrangler', ...(env === 'local' ? ['d1', 'execute', db, '--local', '--command', 'SELECT 1 AS ok'] : ['d1', 'info', db, '--env', env])];

function run(command, commandArgs) {
  return spawnSync(command, commandArgs, { cwd: apiDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}
function fail(message) { console.error(message); process.exitCode = 1; }
function quoteSql(value) { return `'${String(value).replaceAll("'", "''")}'`; }
function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolveAnswer) => rl.question(question, (answer) => { rl.close(); resolveAnswer(answer.trim()); }));
}
function askHidden(question) {
  return new Promise((resolveAnswer, reject) => {
    if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') return reject(new Error('A local interactive terminal is required.'));
    process.stdout.write(question);
    let value = '';
    const restore = () => { process.stdin.setRawMode(false); process.stdin.pause(); process.stdin.removeListener('data', onData); };
    const onData = (buffer) => {
      for (const char of buffer.toString('utf8')) {
        if (char === '\u0003') { restore(); process.stdout.write('\n'); reject(new Error('Cancelled.')); return; }
        if (char === '\r' || char === '\n') { restore(); process.stdout.write('\n'); resolveAnswer(value); return; }
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ') value += char;
      }
    };
    process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.on('data', onData);
  });
}

console.log(`TECH_OWNER bootstrap target: ${env} (${db})`);
const who = run('pnpm', ['exec', 'wrangler', 'whoami']);
if (who.status !== 0) { fail('Cloudflare Wrangler authorization is unavailable. Sign in with `pnpm --filter @taiyue/api exec wrangler login`, then rerun.'); process.exit(); }
const info = run('pnpm', wrangler);
if (info.status !== 0) { fail(`Could not verify the ${env} D1 database or authorization. Check the environment database ID and D1 access; no owner was created.`); process.exit(); }

let tempDir;
try {
  const login = await ask('Owner username: ');
  if (!/^[A-Za-z0-9._-]{3,64}$/.test(login)) throw new Error('Username must be 3–64 letters, digits, dot, underscore, or dash.');
  const password = await askHidden('Owner password (minimum 12 characters, hidden): ');
  if (password.length < 12 || password.length > 200) throw new Error('Password must contain 12–200 characters.');
  const salt = randomBytes(16), hash = pbkdf2Sync(password, salt, 210_000, 32, 'sha256');
  const createdAt = new Date().toISOString();
  const sql = `INSERT INTO tech_owners (id,login,display_name,password_hash,password_salt,password_iter,status,created_at,updated_at) VALUES (${quoteSql(randomUUID())},${quoteSql(login)},${quoteSql(login)},${quoteSql(hash.toString('base64'))},${quoteSql(salt.toString('base64'))},210000,'ACTIVE',${quoteSql(createdAt)},${quoteSql(createdAt)});`;
  tempDir = mkdtempSync(resolve(tmpdir(), 'taiyue-tech-owner-'));
  const file = resolve(tempDir, 'bootstrap.sql');
  writeFileSync(file, sql, { mode: 0o600, flag: 'wx' }); chmodSync(file, 0o600);
  const executeArgs = ['exec', 'wrangler', 'd1', 'execute', db, ...(env === 'local' ? ['--local'] : ['--remote', '--env', env]), '--file', file];
  const created = run('pnpm', executeArgs);
  if (created.status !== 0) throw new Error(`D1 insert failed for ${env}. The existing owner was not overwritten. Confirm migrations and uniqueness, then rerun; no password was changed.`);
  console.log(`TECH_OWNER ${login} created in ${env} D1. The password was not displayed or saved.`);
} catch (error) {
  fail(error instanceof Error ? error.message : 'Owner initialization failed.');
} finally {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
}
