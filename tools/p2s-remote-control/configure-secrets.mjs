import { createHash, randomBytes, pbkdf2Sync } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { accessSync, chmodSync, closeSync, constants, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const ITERATIONS = 310_000;
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, '../..');
const TOKEN_FILE = resolve(SCRIPT_DIR, '../p2s-connection/.env.remote-control');
const ADMIN_CONFIG = resolve(SCRIPT_DIR, 'admin/wrangler.jsonc');
const DATABASE = 'taiyue-p2s-test';

export function validateWorkerConfig(config) {
  if (config.workers_dev !== false || config.preview_urls !== false) {
    throw new Error('Both workers_dev and preview_urls must remain false during credential setup.');
  }
}

export function parseTokenFile(text) {
  const match = /^P2S_REMOTE_GATEWAY_TOKEN=([0-9a-f]{64})\n?$/i.exec(text);
  if (!match) throw new Error('Local Gateway token file is malformed; it was not changed.');
  return match[1];
}

export function buildCredentialSql(username, passwordHash, gatewayTokenHash) {
  if (!/^[A-Za-z0-9_.@-]{1,128}$/.test(username)) throw new Error('Username must use 1–128 letters, numbers, dot, underscore, @, or hyphen.');
  if (!/^pbkdf2-sha256\$310000\$[0-9a-f]{32}\$[0-9a-f]{64}$/i.test(passwordHash)) throw new Error('Password verifier is malformed.');
  if (!/^[0-9a-f]{64}$/i.test(gatewayTokenHash)) throw new Error('Gateway token hash is malformed.');
  const quote = (value) => `'${value.replaceAll("'", "''")}'`;
  return `INSERT INTO app_config(id, admin_username, admin_password_hash, gateway_token_hash, updated_at)\nVALUES ('singleton', ${quote(username)}, ${quote(passwordHash)}, ${quote(gatewayTokenHash)}, ${quote(new Date().toISOString())})\nON CONFLICT(id) DO NOTHING;`;
}

function run(args, { capture = false } = {}) {
  const result = spawnSync('npm', args, { cwd: SCRIPT_DIR, encoding: 'utf8', maxBuffer: 1024 * 1024, timeout: 60_000 });
  if (result.error || result.status !== 0) throw new Error('Cloudflare CLI operation failed; no credential values were printed.');
  return capture ? result.stdout || '' : '';
}

function preflight() {
  if (Number(process.versions.node.split('.')[0]) < 20) throw new Error('Node.js 20+ is required.');
  if (!existsSync(resolve(SCRIPT_DIR, 'node_modules/.bin/wrangler'))) throw new Error('Wrangler is not installed here; run npm install in tools/p2s-remote-control first.');
  const admin = JSON.parse(readFileSync(ADMIN_CONFIG, 'utf8'));
  const device = JSON.parse(readFileSync(resolve(SCRIPT_DIR, 'device/wrangler.jsonc'), 'utf8'));
  validateWorkerConfig(admin);
  validateWorkerConfig(device);
  try { accessSync(dirname(TOKEN_FILE), constants.W_OK); } catch { throw new Error('Local Gateway token directory is missing or not writable.'); }
  const ignored = spawnSync('git', ['check-ignore', '--quiet', '--no-index', relative(REPO_ROOT, TOKEN_FILE)], { cwd: REPO_ROOT });
  if (ignored.status !== 0) throw new Error('Local Gateway token path is not ignored by Git; no credentials were changed.');
  run(['exec', '--', 'wrangler', 'whoami']);
  const output = run(['exec', '--', 'wrangler', 'd1', 'execute', DATABASE, '--remote', '--config', ADMIN_CONFIG, '--command', "SELECT COUNT(*) AS configured FROM app_config WHERE id = 'singleton'", '--json'], { capture: true });
  let parsed;
  try { parsed = JSON.parse(output); } catch { throw new Error('Could not verify the D1 credential table; apply migrations before setup.'); }
  const text = JSON.stringify(parsed);
  const match = /"configured"\s*:\s*(\d+)/.exec(text);
  if (!match) throw new Error('Could not verify the D1 credential row; no credentials were changed.');
  return { configured: Number(match[1]) > 0 };
}

function ensureTokenFile() {
  if (existsSync(TOKEN_FILE)) throw new Error('Local Gateway token already exists; it was preserved. Resume setup with "npm run resume:credentials".');
  const token = randomBytes(32).toString('hex');
  const fd = openSync(TOKEN_FILE, 'wx', 0o600);
  try { writeFileSync(fd, `P2S_REMOTE_GATEWAY_TOKEN=${token}\n`); fsyncSync(fd); }
  catch (error) { closeSync(fd); rmSync(TOKEN_FILE, { force: true }); throw error; }
  closeSync(fd);
  return token;
}

function readTokenFile() {
  let stat;
  try { stat = lstatSync(TOKEN_FILE); } catch { throw new Error('Resume requires the existing local Gateway token file; no credentials were changed.'); }
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Local Gateway token path must be a regular file; it was not changed.');
  if ((stat.mode & 0o077) !== 0) chmodSync(TOKEN_FILE, 0o600);
  return parseTokenFile(readFileSync(TOKEN_FILE, 'utf8'));
}

async function hidden(prompt) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') throw new Error('Run this from a local interactive Mac terminal.');
  return new Promise((resolvePrompt, reject) => {
    process.stdout.write(prompt);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    let value = '';
    const finish = (error) => {
      process.stdin.off('data', onData);
      process.stdin.setRawMode(false);
      process.stdout.write('\n');
      error ? reject(error) : resolvePrompt(value);
    };
    const onData = (chunk) => {
      for (const char of chunk.toString()) {
        if (char === '\r' || char === '\n') return finish();
        if (char === '\u0003') return finish(new Error('Input cancelled.'));
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ' && char <= '~') value += char;
      }
    };
    process.stdin.on('data', onData);
  });
}

async function promptUsername() {
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try { return (await input.question('Admin username: ')).trim(); }
  finally { input.close(); }
}

async function getPasswordHash() {
  let password = await hidden('Admin password (hidden): ');
  let confirmation = await hidden('Confirm admin password (hidden): ');
  if (password.length < 12 || password !== confirmation) throw new Error('Passwords must match and contain at least 12 characters.');
  const salt = randomBytes(16);
  const digest = pbkdf2Sync(password, salt, ITERATIONS, 32, 'sha256');
  password = '';
  confirmation = '';
  return `pbkdf2-sha256$${ITERATIONS}$${salt.toString('hex')}$${digest.toString('hex')}`;
}

function writePrivateSql(sql) {
  const dir = resolve(tmpdir(), `taiyue-p2s-${process.pid}-${randomBytes(6).toString('hex')}`);
  const path = resolve(dir, 'credentials.sql');
  mkdirSync(dir, { mode: 0o700 });
  try { writeFileSync(path, `${sql}\n`, { mode: 0o600, flag: 'wx' }); }
  catch (error) { rmSync(dir, { recursive: true, force: true }); throw error; }
  return { dir, path };
}

async function main() {
  const mode = process.argv[2] === '--resume' ? 'resume' : process.argv[2] === '--preflight-only' ? 'preflight' : process.argv.length > 2 ? 'invalid' : 'initial';
  if (mode === 'invalid') throw new Error('Usage: npm run configure:credentials | npm run resume:credentials | npm run configure:credentials -- --preflight-only');
  const { configured } = preflight();
  if (mode === 'preflight') {
    console.log(`Preflight PASS: Wrangler auth, D1 app_config schema, disabled routes, and ignored local token path verified; credentials ${configured ? 'already exist' : 'are not yet configured'}.`);
    return;
  }
  const tokenExists = existsSync(TOKEN_FILE);
  if (configured) throw new Error('D1 credentials are already configured; nothing was changed.');
  if (mode === 'initial' && tokenExists) throw new Error('A local Gateway token already exists; it was preserved. Use "npm run resume:credentials".');
  if (mode === 'resume' && !tokenExists) throw new Error('Resume requires the existing local Gateway token file; no credentials were changed.');

  const username = await promptUsername();
  if (!/^[A-Za-z0-9_.@-]{1,128}$/.test(username)) throw new Error('Username must use 1–128 letters, numbers, dot, underscore, @, or hyphen.');
  const passwordHash = await getPasswordHash();
  const token = mode === 'resume' ? readTokenFile() : ensureTokenFile();
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const sql = buildCredentialSql(username, passwordHash, tokenHash);
  const temp = writePrivateSql(sql);
  try {
    run(['exec', '--', 'wrangler', 'd1', 'execute', DATABASE, '--remote', '--config', ADMIN_CONFIG, '--file', temp.path, '--yes']);
  } finally { rmSync(temp.dir, { recursive: true, force: true }); }
  const stat = lstatSync(TOKEN_FILE);
  if ((stat.mode & 0o777) !== 0o600) chmodSync(TOKEN_FILE, 0o600);
  console.log('Database credentials configured. D1 stores only the PBKDF2 admin verifier and SHA-256 Gateway token hash. The 256-bit Gateway token remains in the ignored mode-0600 local file. Public routes remain disabled.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
