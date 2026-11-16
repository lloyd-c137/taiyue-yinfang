import net from 'node:net';
import tls from 'node:tls';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import mqtt from 'mqtt';

const CA_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'printer.cer');
const REPORT_TOPIC = (serial) => `device/${serial}/report`;
const REQUEST_TOPIC = (serial) => `device/${serial}/request`;

function checkP2SIdentity(serial, certificate) {
  const standardError = tls.checkServerIdentity(serial, certificate);
  if (!standardError) return undefined;
  // Bambu's documented printer certificate identity is its serial in CN.
  // Keep Node's normal SAN check; fall back only when that exact CN matches.
  if (standardError.code === 'ERR_TLS_CERT_ALTNAME_INVALID' && certificate.subject?.CN === serial) return undefined;
  return Object.assign(new Error('P2S certificate identity does not match P2S_SERIAL'), { code: 'ERR_P2S_SERIAL_MISMATCH' });
}

export async function probeTcp(host, port, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const finish = (result) => { socket.destroy(); resolve(result); };
    socket.setTimeout(timeoutMs, () => finish({ ok: false, reason: 'TIMEOUT' }));
    socket.once('connect', () => finish({ ok: true, reason: 'CONNECTED' }));
    socket.once('error', (error) => {
      const reason = error.code === 'ECONNREFUSED' ? 'REFUSED'
        : ['ENETUNREACH', 'EHOSTUNREACH', 'ENOTFOUND'].includes(error.code) ? 'NETWORK_UNREACHABLE'
          : error.code || 'NETWORK_ERROR';
      finish({ ok: false, reason });
    });
  });
}

export async function verifyTls(host, serial, ca, timeoutMs = 5000) {
  ca ??= await readFile(CA_FILE);
  return new Promise((resolve) => {
    let peerCertificate;
    const socket = tls.connect({
      host,
      port: 8883,
      servername: serial,
      ca,
      rejectUnauthorized: true,
      checkServerIdentity: (_servername, certificate) => {
        peerCertificate = certificate;
        return checkP2SIdentity(serial, certificate);
      },
    });
    const timer = setTimeout(() => {
      socket.destroy();
      resolve({ ok: false, reason: 'TLS_TIMEOUT', fingerprint: null });
    }, timeoutMs);
    socket.once('secureConnect', () => {
      clearTimeout(timer);
      const result = {
        ok: socket.authorized,
        reason: socket.authorized ? 'VERIFIED' : String(socket.authorizationError || 'TLS_VERIFY_FAILED'),
        fingerprint: socket.getPeerCertificate()?.fingerprint256 || null,
        identityMatched: socket.getPeerCertificate()?.subject?.CN === serial,
      };
      socket.end();
      resolve(result);
    });
    socket.once('error', (error) => {
      clearTimeout(timer);
      const certificate = peerCertificate || socket.getPeerCertificate();
      resolve({
        ok: false,
        reason: error.code || 'TLS_ERROR',
        fingerprint: certificate?.fingerprint256 || null,
        identityMatched: certificate?.subject?.CN === serial,
      });
    });
  });
}

function number(value) {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseTelemetry(message) {
  let payload;
  try { payload = JSON.parse(message.toString()); } catch { return null; }
  const print = payload?.print?.print ?? payload?.print ?? payload;
  const keys = ['gcode_state', 'mc_percent', 'nozzle_temper', 'bed_temper', 'mc_remaining_time', 'mc_print_error_code', 'print_error', 'lights_report'];
  if (!print || !keys.some((key) => Object.hasOwn(print, key))) return null;
  const status = {
    deviceState: typeof print.gcode_state === 'string' ? print.gcode_state : null,
    progressPercent: number(print.mc_percent),
    nozzleTemperatureC: number(print.nozzle_temper),
    bedTemperatureC: number(print.bed_temper),
    remainingMinutes: number(print.mc_remaining_time),
    errorCode: print.mc_print_error_code ?? print.print_error ?? null,
  };
  const chamberLight = Array.isArray(print.lights_report)
    ? print.lights_report.find((light) => light?.node === 'chamber_light')?.mode
    : undefined;
  if (['on', 'off', 'flashing'].includes(chamberLight)) status.chamberLight = chamberLight;
  return status;
}

function errorCategory(error) {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  if (code === 'ERR_P2S_SERIAL_MISMATCH' || code === 'ERR_TLS_CERT_ALTNAME_INVALID' || code.startsWith('CERT_') || code.includes('TLS')) return 'TLS';
  if (code === '5' || /not authorized|bad user name or password/i.test(message)) return 'AUTHENTICATION';
  if (/ECONN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN/.test(code)) return 'NETWORK';
  return 'PROTOCOL';
}

/** Small P2S LAN MQTT client with telemetry and one allowlisted light operation. */
export class P2SClient {
  #host;
  #serial;
  #accessCode;
  #ca;
  #staleAfterMs;
  #client = null;
  #connected = false;
  #stopping = false;
  #retryTimer = null;
  #retry = 0;
  #subscribed = false;
  #commandSequence = 0;
  #listeners = new Set();
  #status = {
    online: false,
    connectionState: 'OFFLINE',
    deviceState: null,
    progressPercent: null,
    nozzleTemperatureC: null,
    bedTemperatureC: null,
    remainingMinutes: null,
    errorCode: null,
    chamberLight: null,
    updatedAt: null,
    stale: true,
    lastError: null,
  };

  constructor({ host, serial, accessCode, staleAfterMs = 15_000 }) {
    if (!host || !serial || !accessCode) throw new Error('P2S_IP, P2S_SERIAL, and P2S_ACCESS_CODE are required');
    this.#host = host;
    this.#serial = serial;
    this.#accessCode = accessCode;
    this.#ca = readFile(CA_FILE);
    this.#staleAfterMs = staleAfterMs;
  }

  get isConnected() { return this.#connected; }
  get isSubscribed() { return this.#subscribed; }

  onStatus(callback) {
    this.#listeners.add(callback);
    callback(this.getStatus());
    return () => this.#listeners.delete(callback);
  }

  getStatus() {
    const stale = !this.#status.updatedAt || Date.now() - Date.parse(this.#status.updatedAt) > this.#staleAfterMs;
    return { ...this.#status, stale, online: this.#connected && !stale };
  }

  async setChamberLight(mode, { timeoutMs = 6000 } = {}) {
    if (mode !== 'on' && mode !== 'off') throw Object.assign(new Error('INVALID_LIGHT_MODE'), { code: 'INVALID_LIGHT_MODE' });
    const before = this.getStatus();
    if (!before.online || before.stale) throw Object.assign(new Error('DEVICE_OFFLINE_OR_STALE'), { code: 'DEVICE_OFFLINE_OR_STALE' });
    if (!['IDLE', 'FINISH'].includes(before.deviceState)) throw Object.assign(new Error('PRINTER_BUSY'), { code: 'PRINTER_BUSY' });
    if (!['on', 'off'].includes(before.chamberLight)) throw Object.assign(new Error('LIGHT_STATE_UNAVAILABLE'), { code: 'LIGHT_STATE_UNAVAILABLE' });
    if (!this.#client || !this.#subscribed) throw Object.assign(new Error('MQTT_NOT_READY'), { code: 'MQTT_NOT_READY' });

    const sequenceId = String(++this.#commandSequence);
    const sentAt = Date.now();
    const client = this.#client;
    const deviceAck = await new Promise((resolve, reject) => {
      let published = false;
      const finish = (error, value) => {
        clearTimeout(timer);
        client.off('message', onMessage);
        if (error) reject(error);
        else resolve(value);
      };
      const timer = setTimeout(() => finish(
        Object.assign(new Error('DEVICE_ACK_TIMEOUT'), { code: 'DEVICE_ACK_TIMEOUT', published }),
      ), timeoutMs);
      const onMessage = (topic, message) => {
        if (topic !== REPORT_TOPIC(this.#serial)) return;
        let packet;
        try { packet = JSON.parse(message.toString())?.system; } catch { return; }
        if (packet?.command !== 'ledctrl' || String(packet.sequence_id) !== sequenceId) return;
        if (String(packet.result || '').toLowerCase() === 'success') finish(null, packet);
        else finish(Object.assign(new Error('DEVICE_REJECTED_COMMAND'), { code: 'DEVICE_REJECTED_COMMAND', published }));
      };
      client.on('message', onMessage);
      client.publish(REQUEST_TOPIC(this.#serial), JSON.stringify({
        system: {
          sequence_id: sequenceId,
          command: 'ledctrl',
          led_node: 'chamber_light',
          led_mode: mode,
          led_on_time: 500,
          led_off_time: 500,
          loop_times: 1,
          interval_time: 1000,
        },
      }), { qos: 0, retain: false }, (error) => {
        if (error) finish(Object.assign(new Error('MQTT_PUBLISH_FAILED'), { code: 'MQTT_PUBLISH_FAILED', published: false }));
        else published = true;
      });
    });
    const reported = await this.#waitForLight(mode, sentAt, timeoutMs);
    return {
      published: true,
      acknowledged: true,
      deviceResult: String(deviceAck.result),
      previousLight: before.chamberLight,
      requestedLight: mode,
      telemetryConfirmed: reported,
      currentLight: this.getStatus().chamberLight,
    };
  }

  async connect() {
    this.#stopping = false;
    return this.#open(true);
  }

  async waitForStatus(timeoutMs = 12_000) {
    const current = this.getStatus();
    if (current.updatedAt && !current.stale) return current;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(Object.assign(new Error('No fresh printer telemetry before timeout'), { code: 'TELEMETRY_TIMEOUT' }));
      }, timeoutMs);
      const off = this.onStatus((status) => {
        if (status.updatedAt && !status.stale) {
          clearTimeout(timer);
          off();
          resolve(status);
        }
      });
    });
  }

  async refreshStatus(timeoutMs = 12_000) {
    if (!this.#client || !this.#connected || !this.#subscribed) throw Object.assign(new Error('MQTT_NOT_READY'), { code: 'MQTT_NOT_READY' });
    const before = Date.parse(this.#status.updatedAt || '') || 0;
    this.#client.publish(REQUEST_TOPIC(this.#serial), JSON.stringify({
      pushing: { sequence_id: String(++this.#commandSequence), command: 'pushall', version: 1, push_target: 1 },
    }), { qos: 0 }, (error) => { if (error) this.#status.lastError = 'PROTOCOL'; });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { off(); reject(Object.assign(new Error('TELEMETRY_TIMEOUT'), { code: 'TELEMETRY_TIMEOUT' })); }, timeoutMs);
      const off = this.onStatus((status) => {
        if (status.updatedAt && Date.parse(status.updatedAt) > before && !status.stale) {
          clearTimeout(timer); off(); resolve(status);
        }
      });
    });
  }

  #waitForLight(mode, afterMs, timeoutMs) {
    const current = this.getStatus();
    if (current.chamberLight === mode && Date.parse(current.updatedAt) >= afterMs) return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => { off(); resolve(false); }, timeoutMs);
      const off = this.onStatus((status) => {
        if (status.chamberLight === mode && Date.parse(status.updatedAt) >= afterMs) {
          clearTimeout(timer);
          off();
          resolve(true);
        }
      });
    });
  }

  async disconnect() {
    this.#stopping = true;
    clearTimeout(this.#retryTimer);
    this.#retryTimer = null;
    const client = this.#client;
    this.#client = null;
    this.#connected = false;
    this.#subscribed = false;
    this.#status = { ...this.#status, online: false, connectionState: 'OFFLINE' };
    this.#emit();
    if (client) await new Promise((resolve) => client.end(true, {}, resolve));
  }

  #emit() {
    const status = this.getStatus();
    for (const listener of this.#listeners) {
      try { listener(status); } catch { /* A consumer callback must not break the MQTT client. */ }
    }
  }

  #scheduleReconnect() {
    if (this.#stopping || this.#retryTimer) return;
    const delay = Math.min(30_000, 1000 * (2 ** Math.min(this.#retry, 5)));
    this.#retry += 1;
    this.#retryTimer = setTimeout(() => {
      this.#retryTimer = null;
      this.#open(false).catch(() => {});
    }, delay);
  }

  async #open(initial) {
    const ca = await this.#ca;
    if (this.#client) this.#client.end(true);
    this.#connected = false;
    this.#subscribed = false;
    this.#status = { ...this.#status, online: false, connectionState: 'CONNECTING' };
    this.#emit();
    return new Promise((resolve, reject) => {
      let settled = false;
      const client = mqtt.connect({
        host: this.#host,
        port: 8883,
        protocol: 'mqtts',
        username: 'bblp',
        password: this.#accessCode,
        clientId: `taiyue-readonly-${process.pid}`,
        keepalive: 15,
        connectTimeout: 8000,
        ca,
        servername: this.#serial,
        rejectUnauthorized: true,
        checkServerIdentity: (_servername, certificate) => checkP2SIdentity(this.#serial, certificate),
        reconnectPeriod: 0,
      });
      this.#client = client;
      const failed = (error) => {
        this.#status = { ...this.#status, lastError: errorCategory(error) };
        if (!settled && initial) {
          settled = true;
          reject(Object.assign(new Error(errorCategory(error)), { category: errorCategory(error), cause: error }));
        }
      };
      client.on('connect', () => {
        this.#connected = true;
        this.#retry = 0;
        this.#status = { ...this.#status, connectionState: 'CONNECTED', lastError: null };
        this.#emit();
        client.subscribe(REPORT_TOPIC(this.#serial), { qos: 0 }, (error, grants) => {
          if (error || grants?.some((grant) => grant.qos === 128)) {
            failed(error || Object.assign(new Error('MQTT subscription rejected'), { code: 'SUBSCRIBE_REJECTED' }));
            client.end(true);
            return;
          }
          this.#subscribed = true;
          this.#emit();
          client.publish(REQUEST_TOPIC(this.#serial), JSON.stringify({
            pushing: { sequence_id: '0', command: 'pushall', version: 1, push_target: 1 },
          }), { qos: 0 }, (publishError) => {
            if (publishError) failed(publishError);
          });
          if (!settled) { settled = true; resolve(); }
        });
      });
      client.on('message', (topic, message) => {
        if (topic !== REPORT_TOPIC(this.#serial)) return;
        const fields = parseTelemetry(message);
        if (!fields) return;
        this.#status = {
          ...this.#status,
          ...fields,
          updatedAt: new Date().toISOString(),
          connectionState: 'CONNECTED',
          lastError: null,
        };
        this.#emit();
      });
      client.on('error', failed);
      client.on('close', () => {
        if (this.#client !== client) return;
        this.#client = null;
        this.#connected = false;
        this.#subscribed = false;
        this.#status = { ...this.#status, online: false, connectionState: 'OFFLINE' };
        this.#emit();
        if (!settled && initial) {
          settled = true;
          reject(Object.assign(new Error(this.#status.lastError || 'NETWORK'), { category: this.#status.lastError || 'NETWORK' }));
        }
        this.#scheduleReconnect();
      });
    });
  }
}
