import { randomBytes, pbkdf2Sync } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { writeFileSync, existsSync } from 'node:fs';

const iterations = 310_000;
const localTokenFile = '../p2s-connection/.env.remote-control';

function hidden(prompt) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') throw new Error('Run this from a local interactive Mac terminal.');
  return new Promise((resolve, reject) => {
    process.stdout.write(prompt);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    let value = '';
    const onData = (chunk) => {
      for (const char of chunk.toString()) {
        if (char === '\r' || char === '\n') {
          process.stdin.off('data', onData);
          process.stdin.setRawMode(false);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (char === '\u0003') {
          process.stdin.off('data', onData);
          process.stdin.setRawMode(false);
          process.stdout.write('\n');
          reject(new Error('Cancelled.'));
          return;
        }
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ' && char <= '~') value += char;
      }
    };
    process.stdin.on('data', onData);
  });
}

function run(command, args, input) {
  const result = spawnSync(command, args, input === undefined
    ? { stdio: 'inherit' }
    : { input, stdio: ['pipe', 'inherit', 'inherit'] });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed with exit ${result.status}`);
}

if (existsSync(localTokenFile)) throw new Error(`${localTokenFile} already exists; preserve it and configure secrets manually.`);

try {
  let password = await hidden('Admin password (hidden): ');
  const confirmation = await hidden('Confirm admin password (hidden): ');
  if (password.length < 12 || password !== confirmation) throw new Error('Passwords must match and contain at least 12 characters.');
  const salt = randomBytes(16);
  const derived = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
  const passwordHash = `pbkdf2-sha256$${iterations}$${salt.toString('hex')}$${derived.toString('hex')}`;
  password = '';

  run('npm', ['exec', '--', 'wrangler', 'secret', 'put', 'ADMIN_PASSWORD_HASH', '--config', 'admin/wrangler.jsonc'], `${passwordHash}\n`);
  const gatewayToken = randomBytes(32).toString('hex');
  run('npm', ['exec', '--', 'wrangler', 'secret', 'put', 'DEVICE_GATEWAY_TOKEN', '--config', 'device/wrangler.jsonc'], `${gatewayToken}\n`);
  writeFileSync(localTokenFile, `P2S_REMOTE_GATEWAY_TOKEN=${gatewayToken}\n`, { mode: 0o600, flag: 'wx' });
  run('npm', ['run', 'deploy:admin']);
  run('npm', ['run', 'deploy:device']);
  console.log('Secrets configured locally and both authenticated Worker routes deployed. Save the printed admin/device URLs; Gateway polling remains disabled until enabled in its local shell.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
