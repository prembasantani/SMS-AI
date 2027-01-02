/**
 * Encrypted backup envelope: scrypt(passphrase) -> 256-bit key, AES-256-GCM.
 * Pure: randomness is injected so this runs in Node tests, Hermes and the browser alike.
 * Uses its own UTF-8 and base64 codecs because TextDecoder/atob are not guaranteed on every runtime.
 */
import { gcm } from '@noble/ciphers/aes.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';

export const BACKUP_FORMAT = 'pawket-backup';
const AAD_TEXT = 'pawket-backup:v1';

export interface BackupEnvelope {
  format: typeof BACKUP_FORMAT;
  v: 1;
  kdf: { name: 'scrypt'; N: number; r: number; p: number; salt: string };
  cipher: 'aes-256-gcm';
  nonce: string;
  ct: string;
}

export class WrongPassphraseError extends Error {
  constructor() {
    super('Wrong passphrase or damaged backup file');
    this.name = 'WrongPassphraseError';
  }
}

export class NotABackupError extends Error {
  constructor() {
    super('This file is not a Pawket backup');
    this.name = 'NotABackupError';
  }
}

// ---------- codecs ----------

export function utf8Encode(s: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i++;
      }
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}

export function utf8Decode(b: Uint8Array): string {
  let s = '';
  let chunk: number[] = [];
  const flush = () => {
    s += String.fromCharCode(...chunk);
    chunk = [];
  };
  for (let i = 0; i < b.length; ) {
    const c = b[i++];
    let cp: number;
    if (c < 0x80) cp = c;
    else if (c < 0xe0) cp = ((c & 31) << 6) | (b[i++] & 63);
    else if (c < 0xf0) cp = ((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    else cp = ((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    if (cp >= 0x10000) {
      cp -= 0x10000;
      chunk.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 1023));
    } else chunk.push(cp);
    if (chunk.length > 4096) flush();
  }
  flush();
  return s;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function toBase64(b: Uint8Array): string {
  let out = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    out += i + 1 < b.length ? B64[(n >> 6) & 63] : '=';
    out += i + 2 < b.length ? B64[n & 63] : '=';
  }
  return out;
}

export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (B64.indexOf(clean[i]) << 18) |
      (B64.indexOf(clean[i + 1]) << 12) |
      ((i + 2 < clean.length ? B64.indexOf(clean[i + 2]) : 0) << 6) |
      (i + 3 < clean.length ? B64.indexOf(clean[i + 3]) : 0);
    out[o++] = (n >> 16) & 255;
    if (i + 2 < clean.length) out[o++] = (n >> 8) & 255;
    if (i + 3 < clean.length) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}

// ---------- envelope ----------

export interface CryptoOptions {
  /** scrypt cost; 2^15 by default. Tests may lower it. */
  N?: number;
  onProgress?: (fraction: number) => void;
}

async function deriveKey(passphrase: string, salt: Uint8Array, N: number, r: number, p: number, onProgress?: (f: number) => void) {
  const pass = utf8Encode(passphrase.normalize('NFKC'));
  return scryptAsync(pass, salt, { N, r, p, dkLen: 32, asyncTick: 16, onProgress });
}

export async function encryptBackup(
  plaintext: string,
  passphrase: string,
  randomBytes: (n: number) => Uint8Array,
  opts: CryptoOptions = {},
): Promise<string> {
  if (passphrase.length < 8) throw new Error('Passphrase must be at least 8 characters');
  const N = opts.N ?? 1 << 15;
  const r = 8;
  const p = 1;
  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  const key = await deriveKey(passphrase, salt, N, r, p, opts.onProgress);
  const ct = gcm(key, nonce, utf8Encode(AAD_TEXT)).encrypt(utf8Encode(plaintext));
  const env: BackupEnvelope = {
    format: BACKUP_FORMAT,
    v: 1,
    kdf: { name: 'scrypt', N, r, p, salt: toBase64(salt) },
    cipher: 'aes-256-gcm',
    nonce: toBase64(nonce),
    ct: toBase64(ct),
  };
  return JSON.stringify(env);
}

export function parseEnvelope(text: string): BackupEnvelope {
  let env: BackupEnvelope;
  try {
    env = JSON.parse(text);
  } catch {
    throw new NotABackupError();
  }
  if (!env || env.format !== BACKUP_FORMAT || env.v !== 1 || env.kdf?.name !== 'scrypt' || env.cipher !== 'aes-256-gcm') {
    throw new NotABackupError();
  }
  const { N, r, p } = env.kdf;
  // refuse absurd parameters from a crafted file (memory = 128 * N * r bytes)
  if (!Number.isInteger(N) || N < 2 || N > 1 << 20 || (N & (N - 1)) !== 0 || r < 1 || r > 16 || p < 1 || p > 4) {
    throw new NotABackupError();
  }
  return env;
}

export async function decryptBackup(text: string, passphrase: string, opts: CryptoOptions = {}): Promise<string> {
  const env = parseEnvelope(text);
  const key = await deriveKey(passphrase, fromBase64(env.kdf.salt), env.kdf.N, env.kdf.r, env.kdf.p, opts.onProgress);
  try {
    const pt = gcm(key, fromBase64(env.nonce), utf8Encode(AAD_TEXT)).decrypt(fromBase64(env.ct));
    return utf8Decode(pt);
  } catch {
    throw new WrongPassphraseError();
  }
}
