import { randomBytes, pbkdf2Sync } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, lstatSync, openSync, readFileSync, writeFileSync, closeSync, fsyncSync, chmodSync, unlinkSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ITERATIONS = 310_000;
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, '../..');
const TOKEN_FILE = resolve(SCRIPT_DIR, '../p2s-connection/.env.remote-control');
const ADMIN_CONFIG = resolve(SCRIPT_DIR, 'admin/wrangler.jsonc');
const DEVICE_CONFIG = resolve(SCRIPT_DIR, 'device/wrangler.jsonc');
const ADMIN_SECRET = 'ADMIN_PASSWORD_HASH';
const DEVICE_SECRET = 'DEVICE_GATEWAY_TOKEN';

export function validateWorkerConfig(config) {
  if (config.workers_dev !== false || config.preview_urls !== false) {
    throw new Error('Both workers_dev and preview_urls must remain false during secret setup.');
  }
}

export function parseTokenFile(text) {
  const match = /^P2S_REMOTE_GATEWAY_TOKEN=([0-9a-f]{64})\n?$/i.exec(text);
  if (!match) throw new Error('Local Gateway token file is malformed; it was not changed.');
  return match[1];
}

export async function uploadMissingSecrets({ names, adminHash, gatewayToken, putSecret }) {
  const completed = [];
  for (const [name, value] of [[ADMIN_SECRET, adminHash], [DEVICE_SECRET, gatewayToken]]) {
    if (names.has(name)) continue;
    try {
      await putSecret(name, value);
      names.add(name);
      completed.push(name);
    } catch {
      const partial = completed.length ? ` Already stored: ${completed.join(', ')}.` : '';
      throw new Error(`Could not store ${name}.${partial} Local token file is retained; routes remain disabled. Run "npm run resume:secrets" to safely continue without rotating existing secrets.`);
    }
  }
  return completed;
}

function hidden(prompt) {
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

function run(args, { input } = {}) {
  const result = spawnSync('npm', args, {
    cwd: SCRIPT_DIR,
    input,
    encoding: 'utf8',
    maxBuffer: 1024 * 1024,
    timeout: 30_000,
    stdio: input === undefined ? 'pipe' : ['pipe', 'pipe', 'pipe'],
  });
  if (result.error || result.status !== 0) {
    const verb = args.includes('secret') && args.includes('list') ? 'Cloudflare secret preflight' : 'Wrangler command';
    throw new Error(`${verb} failed${result.status === null ? '' : ` (exit ${result.status})`}; no credential value was logged.`);
  }
  return (result.stdout || '').trim();
}

function readConfig(path) {
  let config;
  try { config = JSON.parse(readFileSync(path, 'utf8')); }
  catch { throw new Error(`Cannot read valid JSON configuration: ${relative(REPO_ROOT, path)}`); }
  validateWorkerConfig(config);
  return config;
}

function secretNames(configPath) {
  const output = run(['exec', '--', 'wrangler', 'secret', 'list', '--config', configPath, '--format', 'json']);
  let rows;
  try { rows = JSON.parse(output); } catch { throw new Error('Wrangler returned an unreadable secret list; no secrets were changed.'); }
  if (!Array.isArray(rows)) throw new Error('Wrangler returned an unexpected secret list; no secrets were changed.');
  return new Set(rows.map((row) => row?.name).filter((name) => typeof name === 'string'));
}

function preflight() {
  if (Number(process.versions.node.split('.')[0]) < 20) throw new Error('Node.js 20+ is required.');
  if (!existsSync(resolve(SCRIPT_DIR, 'node_modules/.bin/wrangler'))) throw new Error('Wrangler is not installed here; run npm install in tools/p2s-remote-control first.');
  const admin = readConfig(ADMIN_CONFIG);
  const device = readConfig(DEVICE_CONFIG);
  if (!admin.secrets?.required?.includes(ADMIN_SECRET) || !device.secrets?.required?.includes(DEVICE_SECRET)) {
    throw new Error('Worker secret requirements are missing from Wrangler config.');
  }
  const tokenDirectory = dirname(TOKEN_FILE);
  try { accessSync(tokenDirectory, constants.W_OK); } catch { throw new Error('Local Gateway token directory is missing or not writable.'); }
  const ignored = spawnSync('git', ['check-ignore', '--quiet', '--no-index', relative(REPO_ROOT, TOKEN_FILE)], { cwd: REPO_ROOT });
  if (ignored.status !== 0) throw new Error('Local Gateway token path is not ignored by Git; no credentials were changed.');

  run(['exec', '--', 'wrangler', 'whoami']);
  const adminSecrets = secretNames(ADMIN_CONFIG);
  const deviceSecrets = secretNames(DEVICE_CONFIG);
  return { adminSecrets, deviceSecrets };
}

function ensureTokenFile() {
  if (existsSync(TOKEN_FILE)) throw new Error('Local Gateway token file already exists; it was preserved. Use "npm run resume:secrets" to continue without rotating it.');
  const token = randomBytes(32).toString('hex');
  const fd = openSync(TOKEN_FILE, 'wx', 0o600);
  try {
    writeFileSync(fd, `P2S_REMOTE_GATEWAY_TOKEN=${token}\n`);
    fsyncSync(fd);
  } catch (error) {
    closeSync(fd);
    unlinkSync(TOKEN_FILE);
    throw error;
  }
  closeSync(fd);
  return token;
}

function readTokenFile() {
  let stat;
  try { stat = lstatSync(TOKEN_FILE); } catch { throw new Error('Local Gateway token file is missing; no secret was changed.'); }
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Local Gateway token path must be a regular file; it was not changed.');
  if ((stat.mode & 0o077) !== 0) chmodSync(TOKEN_FILE, 0o600);
  return parseTokenFile(readFileSync(TOKEN_FILE, 'utf8'));
}

async function getPasswordHash() {
  let password = await hidden('Admin password (hidden): ');
  let confirmation = await hidden('Confirm admin password (hidden): ');
  if (password.length < 12 || password !== confirmation) throw new Error('Passwords must match and contain at least 12 characters.');
  const salt = randomBytes(16);
  const digest = pbkdf2Sync(password, salt, ITERATIONS, 32, 'sha256');
  const result = `pbkdf2-sha256$${ITERATIONS}$${salt.toString('hex')}$${digest.toString('hex')}`;
  password = '';
  confirmation = '';
  return result;
}

async function main() {
  const mode = process.argv[2] === '--resume' ? 'resume' : process.argv[2] === '--preflight-only' ? 'preflight' : process.argv.length > 2 ? 'invalid' : 'initial';
  if (mode === 'invalid') throw new Error('Usage: npm run configure:secrets | npm run resume:secrets | npm run configure:secrets -- --preflight-only');
  const { adminSecrets, deviceSecrets } = preflight();
  const tokenExists = existsSync(TOKEN_FILE);
  if (mode === 'preflight') {
    console.log('Preflight PASS: Wrangler auth, deployed Workers, secret-list access, Wrangler configs with public routes disabled, and ignored local token path verified.');
    return;
  }
  if (mode === 'initial' && (tokenExists || adminSecrets.has(ADMIN_SECRET) || deviceSecrets.has(DEVICE_SECRET))) {
    throw new Error('Existing local or Worker credentials detected; none were overwritten. Use "npm run resume:secrets" only when the local token file already belongs to this setup.');
  }
  if (mode === 'resume' && !tokenExists) throw new Error('Resume requires the existing local token file; no credentials were changed.');

  let token = mode === 'resume' ? readTokenFile() : null;
  const adminHash = adminSecrets.has(ADMIN_SECRET) ? null : await getPasswordHash();
  if (!token) token = ensureTokenFile();
  const putSecret = async (name, value) => {
    run(['exec', '--', 'wrangler', 'secret', 'put', name, '--config', name === ADMIN_SECRET ? ADMIN_CONFIG : DEVICE_CONFIG], { input: value });
  };
  const added = await uploadMissingSecrets({
    names: new Set([...(adminSecrets.has(ADMIN_SECRET) ? [ADMIN_SECRET] : []), ...(deviceSecrets.has(DEVICE_SECRET) ? [DEVICE_SECRET] : [])]),
    adminHash,
    gatewayToken: token,
    putSecret,
  });
  const stat = lstatSync(TOKEN_FILE);
  if ((stat.mode & 0o777) !== 0o600) chmodSync(TOKEN_FILE, 0o600);
  console.log(`Secret setup complete. Added ${added.length ? added.join(', ') : 'no secrets (already configured)'}. Local Gateway token is stored in the ignored mode-0600 file. Public routes remain disabled; Worker secret writes deploy code versions but do not run the public-route enable step.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
