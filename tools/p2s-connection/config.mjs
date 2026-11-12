import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';

function ask(prompt) {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  return rl.question(prompt).finally(() => rl.close());
}

function askHidden(prompt) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    return Promise.reject(new Error('Interactive hidden input requires a local TTY.'));
  }
  return new Promise((resolve, reject) => {
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    let value = '';
    const onData = (chunk) => {
      for (const char of chunk.toString()) {
        if (char === '\r' || char === '\n') {
          stdin.off('data', onData);
          stdin.setRawMode(false);
          stdout.write('\n');
          resolve(value);
          return;
        }
        if (char === '\u0003') {
          stdin.off('data', onData);
          stdin.setRawMode(false);
          stdout.write('\n');
          reject(new Error('Input cancelled.'));
          return;
        }
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ' && char <= '~') value += char;
      }
    };
    stdin.on('data', onData);
  });
}

export async function getP2SConfig() {
  let host = process.env.P2S_IP;
  let serial = process.env.P2S_SERIAL;
  let accessCode = process.env.P2S_ACCESS_CODE;
  if ((!host || !serial || !accessCode) && !stdin.isTTY) {
    throw new Error('Set P2S_IP, P2S_SERIAL, and P2S_ACCESS_CODE, or run this command in a local terminal for hidden input.');
  }
  if (!host) host = await ask('P2S IP: ');
  if (!serial) serial = await ask('P2S serial: ');
  if (!accessCode) accessCode = await askHidden('P2S LAN access code (hidden): ');
  return { host: host.trim(), serial: serial.trim(), accessCode: accessCode.trim() };
}
