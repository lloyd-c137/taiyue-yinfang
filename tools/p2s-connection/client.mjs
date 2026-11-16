import net from 'node:net';
import tls from 'node:tls';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import mqtt from 'mqtt';

const CA_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'printer.cer');
const REPORT_TOPIC = (serial) => `device/${serial}/report`;
const REQUEST_TOPIC = (serial) => `device/${serial}/request`;

export function checkP2SIdentity(serial, certificate) {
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

const TRACKED_FIELDS = new Set([
  'gcode_state', 'mc_percent', 'mc_remaining_time', 'layer_num', 'total_layer_num', 'stg_cur', 'subtask_name', 'gcode_file',
  'nozzle_temper', 'nozzle_target_temper', 'bed_temper', 'bed_target_temper', 'spd_lvl', 'spd_mag', 'lights_report',
  'cooling_fan_speed', 'big_fan1_speed', 'big_fan2_speed', 'device', 'ams', 'vir_slot', 'hms', 'mc_print_error_code',
  'print_error', 'wifi_signal', 'ipcam', 'fun', 'sdcard', 'fan_gear',
]);

/** MQTT reports are deltas: recurse into objects, replace arrays as snapshots, and retain omitted values. */
export function mergeP2SDelta(previous, delta) {
  if (!delta || typeof delta !== 'object' || Array.isArray(delta)) return previous;
  const merged = { ...previous };
  for (const [key, value] of Object.entries(delta)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) merged[key] = structuredClone(value);
    else if (value && typeof value === 'object') merged[key] = mergeP2SDelta(merged[key] && typeof merged[key] === 'object' && !Array.isArray(merged[key]) ? merged[key] : {}, value);
    else merged[key] = value;
  }
  return merged;
}

function reportObject(message) {
  let payload;
  try { payload = JSON.parse(message.toString()); } catch { return null; }
  const print = payload?.print?.print ?? payload?.print ?? payload;
  if (!print || typeof print !== 'object' || Array.isArray(print)) return null;
  const hasTrackedField = Object.keys(print).some((key) => TRACKED_FIELDS.has(key));
  return hasTrackedField ? print : null;
}

function percent(value) {
  const parsed = number(value);
  if (parsed === null) return null;
  // P2S reports an integer percentage, but clamp malformed firmware values.
  return Math.max(0, Math.min(100, parsed));
}

function hmsItems(value) {
  if (!Array.isArray(value)) return value ?? null;
  const severities = { 1: 'fatal', 2: 'serious', 3: 'common', 4: 'info' };
  return value.map((item) => {
    if (!item || typeof item !== 'object') return { code: String(item), severity: 'unknown' };
    const attr = number(item.attr), code = number(item.code);
    const severityNumber = code == null ? null : ((Math.trunc(code) >>> 16) & 0xffff);
    const padded = (n) => Math.max(0, Math.trunc(n)).toString(16).toUpperCase().padStart(4, '0');
    const codeString = item.codeString ?? (attr != null && code != null ? `${padded(Math.trunc(attr) >>> 16)}_${padded(Math.trunc(attr) & 0xffff)}_${padded(severityNumber ?? 0)}_${padded(Math.trunc(code) & 0xffff)}` : String(item.code ?? 'UNKNOWN'));
    return { code: String(codeString), severity: item.severity ?? severities[severityNumber] ?? 'unknown', text: item.msg ?? item.message ?? item.description ?? null, module: attr == null ? null : ((Math.trunc(attr) >>> 24) & 0xff) };
  });
}

function normalizeP2SState(raw, observedAt, previousMeta = {}, changedFields = Object.keys(raw)) {
  const device = raw.device && typeof raw.device === 'object' ? raw.device : {};
  const ctcTemp = number(device.ctc?.info?.temp);
  const lights = Array.isArray(raw.lights_report) ? raw.lights_report : [];
  const lightMode = lights.find((light) => light?.node === 'chamber_light')?.mode;
  const trayGroups = Array.isArray(raw.ams?.ams) ? raw.ams.ams : [];
  const trays = trayGroups.flatMap((group, amsIndex) => (Array.isArray(group?.tray) ? group.tray : []).map((tray, trayIndex) => ({
    amsId: number(group?.id) ?? amsIndex,
    slot: trayIndex,
    globalSlot: (number(group?.id) ?? amsIndex) * 4 + trayIndex,
    trayId: tray?.id ?? null,
    material: tray?.tray_type ?? null,
    trayInfoIdx: tray?.tray_info_idx ?? null,
    brand: tray?.tray_sub_brands ?? null,
    color: tray?.tray_color ?? null,
    hex: typeof tray?.tray_color === 'string' ? tray.tray_color.replace(/^#/, '').slice(0, 6) : null,
    remainingPercent: percent(tray?.remain),
    remain: percent(tray?.remain),
    loaded: Boolean(tray?.tray_type || tray?.tray_uuid || tray?.tag_uid),
    tagUid: tray?.tag_uid ?? null,
  })));
  const meta = { ...previousMeta };
  for (const key of changedFields) if (TRACKED_FIELDS.has(key)) meta[key] = { source: 'mqtt.report', observedAt, type: Array.isArray(raw[key]) ? 'array' : raw[key] === null ? 'null' : typeof raw[key] };
  const status = {
    deviceState: typeof raw.gcode_state === 'string' ? raw.gcode_state : undefined,
    progressPercent: percent(raw.mc_percent),
    remainingMinutes: number(raw.mc_remaining_time),
    layer: number(raw.layer_num),
    totalLayers: number(raw.total_layer_num),
    currentStage: raw.stg_cur ?? null,
    taskName: raw.subtask_name ?? null,
    gcodeFile: raw.gcode_file ?? null,
    nozzleTemperatureC: number(raw.nozzle_temper),
    nozzleTargetTemperatureC: number(raw.nozzle_target_temper),
    bedTemperatureC: number(raw.bed_temper),
    bedTargetTemperatureC: number(raw.bed_target_temper),
    chamberTemperatureC: ctcTemp,
    nozzleDiameter: number(device.nozzle?.info?.[0]?.diameter),
    plate: device.plate ?? null,
    speedLevel: number(raw.spd_lvl),
    speedMultiplier: number(raw.spd_mag),
    errorCode: raw.mc_print_error_code ?? raw.print_error ?? null,
    partFanSpeed: number(raw.cooling_fan_speed),
    auxiliaryFanSpeed: number(raw.big_fan1_speed),
    chamberFanSpeed: number(raw.big_fan2_speed),
    chamberLight: ['on', 'off', 'flashing'].includes(lightMode) ? lightMode : undefined,
    airduct: device.airduct ?? null,
    ams: { devices: trayGroups.map((group, index) => ({ id: number(group?.id) ?? index, humidity: number(group?.humidity), humidityIndex: number(group?.humidity_index), temperatureC: number(group?.temp), trays: (group?.tray || []).map((tray, slot) => ({ slot, material: tray?.tray_type ?? null, trayInfoIdx: tray?.tray_info_idx ?? null, brand: tray?.tray_sub_brands ?? null, color: tray?.tray_color ?? null, remainingPercent: percent(tray?.remain), tagUid: tray?.tag_uid ?? null, loaded: Boolean(tray?.tray_type || tray?.tray_uuid || tray?.tag_uid) })) })), trays: trays.map((tray) => ({ ...tray, slot: tray.globalSlot })), externalSpool: raw.vir_slot && typeof raw.vir_slot === 'object' ? { ...raw.vir_slot, trayInfoIdx: raw.vir_slot.tray_info_idx ?? null, material: raw.vir_slot.tray_type ?? null, color: raw.vir_slot.tray_color ?? null, loaded: Boolean(raw.vir_slot.tray_type || raw.vir_slot.tray_uuid || raw.vir_slot.tag_uid), slot: 254, globalSlot: 254 } : raw.vir_slot ?? null },
    hms: hmsItems(raw.hms),
    wifiSignal: raw.wifi_signal ?? null,
    camera: raw.ipcam ?? null,
    functions: raw.fun ?? null,
    sdcard: raw.sdcard ?? null,
    fieldMeta: meta,
    source: 'mqtt.report',
  };
  // Do not turn a valid prior value into null just because a delta omitted its field.
  return Object.fromEntries(Object.entries(status).filter(([, value]) => value !== undefined));
}

export function parseP2STelemetry(message) {
  const raw = reportObject(message);
  if (!raw) return null;
  const observedAt = new Date().toISOString();
  return normalizeP2SState(raw, observedAt);
}

export function buildProjectFilePayload({ sequenceId, fileName, gcodePath, plateId, amsMapping, useAms, bedType = 'auto' }) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._ -]{0,100}\.gcode\.3mf$/i.test(fileName) ||
      !/^Metadata\/[A-Za-z0-9._ -]{1,120}\.gcode$/i.test(gcodePath) || !Number.isInteger(plateId) || plateId < 1 ||
      !Array.isArray(amsMapping) || amsMapping.length < 1 || amsMapping.length > 32 ||
      amsMapping.some((slot) => !Number.isInteger(slot) || slot < -1 || slot > 254) ||
      useAms !== amsMapping.some((slot) => slot >= 0 && slot !== 254)) {
    throw Object.assign(new Error('INVALID_PROJECT_FILE'), { code: 'INVALID_PROJECT_FILE' });
  }
  return {
    sequence_id: String(sequenceId), command: 'project_file', param: gcodePath, url: `ftp:///${fileName}`,
    subtask_name: fileName.replace(/\.gcode\.3mf$/i, ''), use_ams: Boolean(useAms), ams_mapping: amsMapping,
    bed_type: bedType, bed_leveling: true, flow_cali: true, vibration_cali: true, layer_inspect: false, timelapse: false,
    profile_id: '0', project_id: '0', subtask_id: '0', task_id: '0',
  };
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
  #statusRevision = 0;
  #lastPushAllAt = 0;
  #rawState = {};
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
    partFanSpeed: null,
    auxiliaryFanSpeed: null,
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
    // FAILED is a terminal print-job state; the cloud task lock is checked separately.
    if (!['IDLE', 'FINISH', 'FAILED'].includes(before.deviceState)) throw Object.assign(new Error('PRINTER_BUSY'), { code: 'PRINTER_BUSY' });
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

  async startProjectFile({ fileName, plateId, gcodePath = `Metadata/plate_${plateId}.gcode`, amsMapping, useAms, bedType = 'auto' }, { timeoutMs = 25_000 } = {}) {
    const before = this.getStatus();
    if (!before.online || before.stale || !this.#subscribed) throw Object.assign(new Error('DEVICE_OFFLINE_OR_STALE'), { code: 'DEVICE_OFFLINE_OR_STALE' });
    if (!['IDLE', 'FINISH'].includes(before.deviceState) || Number(before.errorCode || 0) !== 0) throw Object.assign(new Error('PRINTER_NOT_IDLE_OR_HAS_ERROR'), { code: 'PRINTER_NOT_IDLE_OR_HAS_ERROR' });
    if (!/^[A-Za-z0-9][A-Za-z0-9._ -]{0,100}\.gcode\.3mf$/i.test(fileName) || !Number.isInteger(plateId) || plateId < 1 || !/^Metadata\/[A-Za-z0-9._ -]{1,120}\.gcode$/i.test(gcodePath) || !Array.isArray(amsMapping) || amsMapping.length < 1 || amsMapping.length > 32 || amsMapping.some((slot) => !Number.isInteger(slot) || slot < -1 || slot > 254) || (useAms !== amsMapping.some((slot) => slot >= 0 && slot !== 254))) throw Object.assign(new Error('INVALID_PROJECT_FILE'), { code: 'INVALID_PROJECT_FILE' });
    const revisionBefore = this.#statusRevision;
    const payload = buildProjectFilePayload({ sequenceId: String(this.#commandSequence + 1), fileName, gcodePath, plateId, amsMapping, useAms, bedType });
    const ack = await this.#publishPrint('project_file', payload, timeoutMs);
    try {
      await this.#waitForTelemetry((state) => ['RUNNING', 'PREPARE'].includes(state.deviceState) && (String(state.gcodeFile ?? '').includes(gcodePath) || String(state.taskName ?? '') === fileName.replace(/\.gcode\.3mf$/i, '')), revisionBefore, timeoutMs);
    } catch { throw Object.assign(new Error('PRINT_START_RESULT_UNKNOWN'), { code: 'PRINT_START_RESULT_UNKNOWN', published: true }); }
    return { acknowledged: true, started: true, deviceResult: String(ack.result) };
  }

  async controlPrint(action, { timeoutMs = 12_000 } = {}) {
    if (!['pause', 'resume', 'stop'].includes(action)) throw Object.assign(new Error('INVALID_PRINT_ACTION'), { code: 'INVALID_PRINT_ACTION' });
    const before = this.getStatus();
    if (!before.online || before.stale || !this.#subscribed) throw Object.assign(new Error('DEVICE_OFFLINE_OR_STALE'), { code: 'DEVICE_OFFLINE_OR_STALE' });
    if (action === 'pause' && before.deviceState !== 'RUNNING') throw Object.assign(new Error('PRINTER_NOT_RUNNING'), { code: 'PRINTER_NOT_RUNNING' });
    if (action === 'resume' && before.deviceState !== 'PAUSE') throw Object.assign(new Error('PRINTER_NOT_PAUSED'), { code: 'PRINTER_NOT_PAUSED' });
    if (action === 'stop' && !['RUNNING', 'PAUSE'].includes(before.deviceState)) throw Object.assign(new Error('PRINTER_NOT_ACTIVE'), { code: 'PRINTER_NOT_ACTIVE' });
    const expected = action === 'pause' ? 'PAUSE' : action === 'resume' ? 'RUNNING' : ['IDLE', 'FINISH'];
    const revisionBefore = this.#statusRevision;
    const ack = await this.#publishPrint(action, {}, timeoutMs);
    try { await this.#waitForTelemetry((state) => Array.isArray(expected) ? expected.includes(state.deviceState) : state.deviceState === expected, revisionBefore, timeoutMs); }
    catch { throw Object.assign(new Error(`${action.toUpperCase()}_RESULT_UNKNOWN`), { code: `${action.toUpperCase()}_RESULT_UNKNOWN`, published: true }); }
    return { acknowledged: true, confirmed: true, deviceResult: String(ack.result) };
  }

  async setPrintSpeed(level, { timeoutMs = 12_000 } = {}) {
    if (![1, 2, 3, 4].includes(level)) throw Object.assign(new Error('INVALID_SPEED_LEVEL'), { code: 'INVALID_SPEED_LEVEL' });
    const before = this.getStatus();
    if (!before.online || before.stale || !this.#subscribed || before.deviceState !== 'RUNNING') throw Object.assign(new Error('SPEED_REQUIRES_FRESH_PRINTING_STATE'), { code: 'SPEED_REQUIRES_FRESH_PRINTING_STATE' });
    const revisionBefore = this.#statusRevision;
    const ack = await this.#publishPrint('print_speed', { param: String(level) }, timeoutMs);
    try { await this.#waitForTelemetry((state) => state.speedLevel === level, revisionBefore, timeoutMs); }
    catch { throw Object.assign(new Error('SPEED_RESULT_UNKNOWN'), { code: 'SPEED_RESULT_UNKNOWN', published: true }); }
    return { acknowledged: true, confirmed: true, speedLevel: level, deviceResult: String(ack.result) };
  }

  async #publishPrint(command, payload, timeoutMs) {
    if (!this.#client || !this.#subscribed) throw Object.assign(new Error('MQTT_NOT_READY'), { code: 'MQTT_NOT_READY' });
    const sequenceId = String(++this.#commandSequence), client = this.#client;
    return new Promise((resolve, reject) => {
      let published = false;
      const finish = (error, value) => { clearTimeout(timer); client.off('message', onMessage); error ? reject(error) : resolve(value); };
      const timer = setTimeout(() => finish(Object.assign(new Error('DEVICE_ACK_TIMEOUT'), { code: 'DEVICE_ACK_TIMEOUT', published })), timeoutMs);
      const onMessage = (topic, message) => {
        if (topic !== REPORT_TOPIC(this.#serial)) return;
        let packet; try { packet = JSON.parse(message.toString())?.print; } catch { return; }
        if (packet?.command !== command || String(packet.sequence_id) !== sequenceId) return;
        if (String(packet.result ?? '').toLowerCase() === 'success') finish(null, packet);
        else finish(Object.assign(new Error('DEVICE_REJECTED_COMMAND'), { code: 'DEVICE_REJECTED_COMMAND', published }));
      };
      client.on('message', onMessage);
      client.publish(REQUEST_TOPIC(this.#serial), JSON.stringify({ print: { ...payload, sequence_id: sequenceId, command } }), { qos: 0, retain: false }, (error) => {
        if (error) finish(Object.assign(new Error('MQTT_PUBLISH_FAILED'), { code: 'MQTT_PUBLISH_FAILED', published: false }));
        else published = true;
      });
    });
  }

  #waitForTelemetry(predicate, revisionBefore, timeoutMs) {
    const current = this.getStatus();
    if (this.#statusRevision > revisionBefore && !current.stale && predicate(current)) return Promise.resolve(current);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { off(); reject(new Error('TELEMETRY_CONFIRMATION_TIMEOUT')); }, timeoutMs);
      const off = this.onStatus((state) => {
        if (this.#statusRevision > revisionBefore && !state.stale && predicate(state)) { clearTimeout(timer); off(); resolve(state); }
      });
    });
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
    // P2S limits full-state requests. A connected session gets one pushall at connect;
    // manual refreshes are coalesced to at most one per five minutes.
    if (Date.now() - this.#lastPushAllAt >= 300_000) this.#requestFullState();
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
          this.#requestFullState(client, (publishError) => { if (publishError) failed(publishError); });
          if (!settled) { settled = true; resolve(); }
        });
      });
      client.on('message', (topic, message) => {
        if (topic !== REPORT_TOPIC(this.#serial)) return;
        const delta = reportObject(message);
        if (!delta) return;
        this.#statusRevision++;
        this.#rawState = mergeP2SDelta(this.#rawState, delta);
        const observedAt = new Date().toISOString();
        const fields = normalizeP2SState(this.#rawState, observedAt, this.#status.fieldMeta || {}, Object.keys(delta));
        this.#status = {
          ...this.#status,
          ...fields,
          updatedAt: observedAt,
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

  #requestFullState(client = this.#client, callback = () => {}) {
    if (!client || !this.#connected || !this.#subscribed) return;
    this.#lastPushAllAt = Date.now();
    client.publish(REQUEST_TOPIC(this.#serial), JSON.stringify({
      pushing: { sequence_id: String(++this.#commandSequence), command: 'pushall', version: 1, push_target: 1 },
    }), { qos: 0, retain: false }, callback);
  }
}
