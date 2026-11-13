// WebCrypto 工具：密码哈希、随机令牌、AES-GCM、HMAC、TOTP、ULID

const enc = new TextEncoder();

export const b64 = (buf: ArrayBuffer | Uint8Array) => {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = ''; for (const c of u) s += String.fromCharCode(c);
  return btoa(s);
};
export const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const hex = (buf: ArrayBuffer | Uint8Array) => [...(buf instanceof Uint8Array ? buf : new Uint8Array(buf))].map((b) => b.toString(16).padStart(2, '0')).join('');

export const PBKDF2_ITER = 210_000;

export async function hashPassword(password: string, saltB64?: string, iter = PBKDF2_ITER) {
  const salt = saltB64 ? unb64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256);
  return { hash: b64(bits), salt: b64(salt), iter };
}

export function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function verifyPassword(password: string, hash: string, salt: string, iter: number) {
  const h = await hashPassword(password, salt, iter);
  return timingSafeEqual(h.hash, hash);
}

export const randomToken = (bytes = 32) => b64(crypto.getRandomValues(new Uint8Array(bytes))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]!);
export const sha256Hex = async (s: string | ArrayBuffer) => hex(await crypto.subtle.digest('SHA-256', typeof s === 'string' ? enc.encode(s) : s));

/** 易读的临时密码（避开 0/O/1/l）。 */
export function tempPassword() {
  const al = 'abcdefghijkmnpqrstuvwxyz23456789';
  const r = crypto.getRandomValues(new Uint8Array(10));
  return [...r].map((x) => al[x % al.length]).join('');
}

async function aesKey(keyB64: string) {
  const raw = unb64(keyB64);
  if (raw.length !== 32) throw new Error('DATA_KEY must be 32 bytes base64');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function encrypt(keyB64: string, plain: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(keyB64), enc.encode(plain));
  return `v1.${b64(iv)}.${b64(ct)}`;
}
export async function decrypt(keyB64: string, boxed: string) {
  const [v, iv, ct] = boxed.split('.');
  if (v !== 'v1') throw new Error('bad ciphertext');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aesKey(keyB64), unb64(ct));
  return new TextDecoder().decode(pt);
}

export async function hmacHex(keyBytes: Uint8Array | string, msg: string, hash: 'SHA-256' | 'SHA-1' = 'SHA-256') {
  const k = await crypto.subtle.importKey('raw', typeof keyBytes === 'string' ? enc.encode(keyBytes) : keyBytes, { name: 'HMAC', hash }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}

// ---- TOTP (RFC 6238, SHA-1, 6 digits, 30 s) ----
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(bytes: Uint8Array) {
  let bits = 0, val = 0, out = '';
  for (const b of bytes) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s: string) {
  const clean = s.replace(/=+$/, '').toUpperCase();
  let bits = 0, val = 0; const out: number[] = [];
  for (const ch of clean) { const i = B32.indexOf(ch); if (i < 0) continue; val = (val << 5) | i; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return new Uint8Array(out);
}
export const newTotpSecret = () => base32Encode(crypto.getRandomValues(new Uint8Array(20)));
export async function totp(secretB32: string, t = Date.now(), step = 30) {
  const counter = Math.floor(t / 1000 / step);
  const msg = new Uint8Array(8); let c = counter;
  for (let i = 7; i >= 0; i--) { msg[i] = c & 255; c = Math.floor(c / 256); }
  const k = await crypto.subtle.importKey('raw', base32Decode(secretB32), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', k, msg));
  const o = h[h.length - 1] & 15;
  const code = (((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1_000_000;
  return code.toString().padStart(6, '0');
}
export async function verifyTotp(secretB32: string, code: string) {
  const now = Date.now();
  for (const d of [-30_000, 0, 30_000]) if (timingSafeEqual(await totp(secretB32, now + d), code)) return true;
  return false;
}

// ---- ULID ----
const CROCK = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function ulid(t = Date.now()) {
  let ts = '', n = t;
  for (let i = 0; i < 10; i++) { ts = CROCK[n % 32] + ts; n = Math.floor(n / 32); }
  const r = crypto.getRandomValues(new Uint8Array(16));
  return ts + [...r].map((x) => CROCK[x % 32]).join('');
}
