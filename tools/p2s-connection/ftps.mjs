import { Client } from 'basic-ftp';
import { createHash } from 'node:crypto';
import { Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkP2SIdentity } from './client.mjs';

const CA_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'printer.cer');
const SAFE_PRINTER_FILE = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,100}\.(?:gcode\.3mf|3mf|stl)$/i;

function classifyFtpError(error) {
  const code = String(error?.code ?? '');
  const message = String(error?.message ?? '');
  if (code === 'ERR_P2S_SERIAL_MISMATCH' || code === 'ERR_TLS_CERT_ALTNAME_INVALID') return 'P2S_SERIAL_MISMATCH';
  if (code.startsWith('ERR_TLS') || /certificate|self.signed|unable to verify/i.test(message)) return 'P2S_TLS_UNTRUSTED';
  if (/^53[0-9]$/.test(code) || /login|authentication|not authorized/i.test(message)) return 'P2S_FTPS_AUTH_FAILED';
  if (/ECONN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN/.test(code)) return 'P2S_NETWORK_UNREACHABLE';
  return 'P2S_FTPS_ERROR';
}

function validSimpleName(name) {
  return typeof name === 'string' && SAFE_PRINTER_FILE.test(name) && !name.includes('..') && !/[\\/:\0]/.test(name);
}

export class P2SFTPS {
  #host;
  #serial;
  #accessCode;
  #client = null;
  #busy = false;

  constructor({ host, serial, accessCode }) {
    this.#host = host;
    this.#serial = serial;
    this.#accessCode = accessCode;
  }

  async #open() {
    const ca = await readFile(CA_FILE);
    const client = new Client(30_000, { allowSeparateTransferHost: false });
    try {
      await client.access({
        host: this.#host,
        port: 990,
        user: 'bblp',
        password: this.#accessCode,
        secure: 'implicit',
        secureOptions: {
          host: this.#host, // Preserve the authenticated TLS session identity for passive data sockets.
          servername: this.#serial,
          ca,
          rejectUnauthorized: true,
          checkServerIdentity: (_host, certificate) => checkP2SIdentity(this.#serial, certificate),
        },
      });
      this.#client = client;
      return client;
    } catch (error) {
      client.close();
      throw Object.assign(new Error(classifyFtpError(error)), { code: classifyFtpError(error) });
    }
  }

  async #run(operation) {
    if (this.#busy) throw Object.assign(new Error('FTPS_OPERATION_BUSY'), { code: 'FTPS_OPERATION_BUSY' });
    this.#busy = true;
    let client;
    try { client = await this.#open(); return await operation(client); }
    catch (error) {
      if (error?.code?.startsWith('P2S_')) throw error;
      throw Object.assign(new Error(classifyFtpError(error)), { code: classifyFtpError(error) });
    } finally { client?.close(); this.#client = null; this.#busy = false; }
  }

  async probe() {
    return this.#run(async (client) => ({ cwd: await client.pwd(), tls: 'PASS', authenticated: true }));
  }

  async list() {
    return this.#run(async (client) => {
      const rows = await client.list();
      return rows.filter((item) => item.type === 1 || item.type === 2).map((item) => ({
        name: item.name, type: item.type === 2 ? 'directory' : 'file',
        size: item.size, modifiedAt: item.modifiedAt instanceof Date && Number.isFinite(item.modifiedAt.getTime()) ? item.modifiedAt.toISOString() : null,
      }));
    });
  }

  async upload(name, source, expectedSize, expectedSha256, onProgress = () => {}) {
    if (!validSimpleName(name)) throw Object.assign(new Error('INVALID_REMOTE_FILE_NAME'), { code: 'INVALID_REMOTE_FILE_NAME' });
    if (!Number.isSafeInteger(expectedSize) || expectedSize <= 0 || expectedSize > 200 * 1024 * 1024) throw Object.assign(new Error('INVALID_FILE_SIZE'), { code: 'INVALID_FILE_SIZE' });
    if (!/^[a-f0-9]{64}$/i.test(expectedSha256 || '')) throw Object.assign(new Error('INVALID_FILE_SHA256'), { code: 'INVALID_FILE_SHA256' });
    return this.#run(async (client) => {
      // Never overwrite a device file. The caller uses operation-scoped names; if a
      // previous uncertain operation left a file behind, require an explicit review.
      if ((await client.list()).some((item) => item.type === 1 && item.name === name)) {
        throw Object.assign(new Error('P2S_REMOTE_FILE_EXISTS'), { code: 'P2S_REMOTE_FILE_EXISTS' });
      }
      const hash = createHash('sha256');
      let bytes = 0;
      const meter = new Transform({ transform(chunk, _encoding, callback) {
        bytes += chunk.length;
        hash.update(chunk);
        onProgress(bytes, expectedSize);
        callback(null, chunk);
      } });
      const piping = pipeline(source, meter);
      try {
        await Promise.all([client.uploadFrom(meter, name), piping]);
        const remoteSize = await client.size(name);
        const uploadedSha256 = hash.digest('hex');
        if (bytes !== expectedSize || remoteSize !== expectedSize || uploadedSha256.toLowerCase() !== expectedSha256.toLowerCase()) {
          throw Object.assign(new Error('P2S_FILE_INTEGRITY_MISMATCH'), { code: 'P2S_FILE_INTEGRITY_MISMATCH' });
        }
        const remoteHash = createHash('sha256');
        let remoteBytes = 0;
        const sink = new Writable({ write(chunk, _encoding, callback) { remoteBytes += chunk.length; remoteHash.update(chunk); callback(); } });
        await client.downloadTo(sink, name);
        const actualSha256 = remoteHash.digest('hex');
        if (remoteBytes !== expectedSize || actualSha256.toLowerCase() !== expectedSha256.toLowerCase()) {
          throw Object.assign(new Error('P2S_FILE_INTEGRITY_MISMATCH'), { code: 'P2S_FILE_INTEGRITY_MISMATCH' });
        }
        return { name, size: remoteSize, sha256: actualSha256, verified: true };
      } catch (error) {
        meter.destroy();
        // A lost FTPS response can mean the remote write completed. Do not delete
        // or retry automatically; surface UNKNOWN and let a fresh listing resolve it.
        if (error?.code === 'P2S_FILE_INTEGRITY_MISMATCH' || error?.code === 'P2S_REMOTE_FILE_EXISTS') throw error;
        throw Object.assign(new Error('P2S_FILE_RESULT_UNKNOWN'), { code: 'P2S_FILE_RESULT_UNKNOWN' });
      }
    });
  }
}

export { classifyFtpError, validSimpleName };
