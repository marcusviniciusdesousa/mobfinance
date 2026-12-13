import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import type { AppLockType } from '@/types/database';

export type LockMethod = 'none' | 'biometric' | 'pin' | 'pattern';

export interface AppLockConfig {
  method: LockMethod;
  pinLength: 4 | 6;
  hasPin: boolean;
  hasPattern: boolean;
}

export interface LockoutState {
  failedAttempts: number;
  lockedUntilMs: number;
  remainingSeconds: number;
}

const DEVICE_SALT_KEY = 'mobfinance.device_lock_salt.v2';
const LEGACY_DIGEST_SALT = 'mobfinance::v1::lock::salt';
const MAX_FREE_ATTEMPTS = 5;
const BASE_LOCKOUT_SECONDS = 30;
const MAX_LOCKOUT_SECONDS = 15 * 60;

const WEAK_PINS = new Set([
  '0000',
  '1111',
  '2222',
  '3333',
  '4444',
  '5555',
  '6666',
  '7777',
  '8888',
  '9999',
  '1234',
  '4321',
  '0123',
  '3210',
  '1212',
  '2580',
  '000000',
  '111111',
  '222222',
  '333333',
  '444444',
  '555555',
  '666666',
  '777777',
  '888888',
  '999999',
  '123456',
  '654321',
  '012345',
  '543210',
  '112233',
  '121212',
  '159753',
]);

export function isWeakPin(pin: string): boolean {
  return WEAK_PINS.has(pin.trim());
}

function buildScopedKeys(userId?: string | null) {
  const scope = userId ? `.${userId.replace(/[^a-zA-Z0-9._-]/g, '_')}` : '';
  return {
    method: `mobfinance.lock_method${scope}`,
    pinHash: `mobfinance.lock_pin_hash${scope}`,
    pinLength: `mobfinance.lock_pin_length${scope}`,
    patternHash: `mobfinance.lock_pattern_hash${scope}`,
    hideBalances: `mobfinance.hide_balances${scope}`,
    failedAttempts: `mobfinance.lock_failed_attempts${scope}`,
    lockedUntil: `mobfinance.lock_locked_until${scope}`,
  } as const;
}

const LEGACY_KEYS = buildScopedKeys(null);

// ---------------------------------------------------------------------------
// SHA-256 puro em TypeScript (RFC 6234) — sem dependências externas
// ---------------------------------------------------------------------------

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8ToBytes(str: string): Uint8Array {
  const encoded = encodeURIComponent(str);
  const bytes: number[] = [];
  for (let i = 0; i < encoded.length; i += 1) {
    if (encoded[i] === '%') {
      bytes.push(Number.parseInt(encoded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(encoded.charCodeAt(i));
    }
  }
  return new Uint8Array(bytes);
}

function sha256Hex(message: string): string {
  const msgBytes = utf8ToBytes(message);
  const bitLen = msgBytes.length * 8;
  const totalLen = (((msgBytes.length + 8) >> 6) + 1) * 64;
  const padded = new Uint8Array(totalLen);
  padded.set(msgBytes);
  padded[msgBytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(totalLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(totalLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 =
        ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
        ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
        (w[i - 15] >>> 3);
      const s1 =
        ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
        ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
        (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Hash legado v1 mantido apenas para verificação única e migração automática
 * para SHA-256 + salt aleatório por dispositivo.
 */
function legacyHashSecret(secret: string): string {
  const input = `${LEGACY_DIGEST_SALT}:${secret}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;

  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + ((i + 1) << 3);
    h2 = Math.imul(h2, 0x85ebca6b);
  }

  const partA = (h1 >>> 0).toString(16).padStart(8, '0');
  const partB = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${partA}${partB}`;
}

function generateRandomHexSalt(byteLength = 16): string {
  const bytes = Crypto.getRandomBytes(byteLength);

  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function getItem(key: string): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    }
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function setItem(key: string, value: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
      }
      return;
    }
    await SecureStore.setItemAsync(key, value);
  } catch {
    // Falha silenciosa em ambientes sem keystore
  }
}

async function deleteItem(key: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
      return;
    }
    await SecureStore.deleteItemAsync(key);
  } catch {
    // Falha silenciosa
  }
}

async function getOrCreateDeviceSalt(): Promise<string> {
  const existing = await getItem(DEVICE_SALT_KEY);
  if (existing && existing.length >= 16) {
    return existing;
  }
  const freshSalt = generateRandomHexSalt(16);
  await setItem(DEVICE_SALT_KEY, freshSalt);
  return freshSalt;
}

async function buildSaltedSha256Record(secret: string): Promise<string> {
  const deviceSalt = await getOrCreateDeviceSalt();
  const digest = sha256Hex(`mobfinance::v2::${deviceSalt}::${secret}`);
  return `sha256$${deviceSalt}$${digest}`;
}

async function verifyStoredSecret(stored: string, candidate: string): Promise<{
  valid: boolean;
  needsUpgrade: boolean;
}> {
  if (stored.startsWith('sha256$')) {
    const parts = stored.split('$');
    if (parts.length !== 3) return { valid: false, needsUpgrade: false };
    const [, salt, expectedDigest] = parts;
    const computed = sha256Hex(`mobfinance::v2::${salt}::${candidate}`);
    return { valid: computed === expectedDigest, needsUpgrade: false };
  }

  const validLegacy = stored === legacyHashSecret(candidate);
  return { valid: validLegacy, needsUpgrade: validLegacy };
}

export async function getAppLockConfig(userId?: string | null): Promise<AppLockConfig> {
  const keys = buildScopedKeys(userId);
  let [rawMethod, rawPinLength, rawPinHash, rawPatternHash] = await Promise.all([
    getItem(keys.method),
    getItem(keys.pinLength),
    getItem(keys.pinHash),
    getItem(keys.patternHash),
  ]);

  // Migração automática transparente de chaves globais legadas para o usuário atual
  if (!rawMethod && userId) {
    const legacyMethod = await getItem(LEGACY_KEYS.method);
    if (legacyMethod && legacyMethod !== 'none') {
      const [lPinLen, lPinHash, lPatternHash] = await Promise.all([
        getItem(LEGACY_KEYS.pinLength),
        getItem(LEGACY_KEYS.pinHash),
        getItem(LEGACY_KEYS.patternHash),
      ]);
      rawMethod = legacyMethod;
      rawPinLength = lPinLen;
      rawPinHash = lPinHash;
      rawPatternHash = lPatternHash;

      await Promise.all([
        setItem(keys.method, legacyMethod),
        lPinLen ? setItem(keys.pinLength, lPinLen) : Promise.resolve(),
        lPinHash ? setItem(keys.pinHash, lPinHash) : Promise.resolve(),
        lPatternHash ? setItem(keys.patternHash, lPatternHash) : Promise.resolve(),
        deleteItem(LEGACY_KEYS.method),
        deleteItem(LEGACY_KEYS.pinLength),
        deleteItem(LEGACY_KEYS.pinHash),
        deleteItem(LEGACY_KEYS.patternHash),
      ]);
    }
  }

  const method: LockMethod =
    rawMethod === 'biometric' || rawMethod === 'pin' || rawMethod === 'pattern'
      ? rawMethod
      : 'none';

  const pinLength: 4 | 6 = rawPinLength === '6' ? 6 : 4;

  return {
    method,
    pinLength,
    hasPin: Boolean(rawPinHash),
    hasPattern: Boolean(rawPatternHash),
  };
}

export async function saveLockMethod(method: LockMethod, userId?: string | null): Promise<void> {
  const keys = buildScopedKeys(userId);
  await setItem(keys.method, method);
}

export async function savePinSecret(pin: string, userId?: string | null): Promise<void> {
  const keys = buildScopedKeys(userId);
  const length: 4 | 6 = pin.length === 6 ? 6 : 4;
  const saltedHash = await buildSaltedSha256Record(pin);
  await Promise.all([
    setItem(keys.pinHash, saltedHash),
    setItem(keys.pinLength, String(length)),
  ]);
  await resetLockAttempts(userId);
}

export async function verifyPinSecret(pin: string, userId?: string | null): Promise<boolean> {
  const keys = buildScopedKeys(userId);
  const stored = await getItem(keys.pinHash);
  if (!stored) return false;
  const { valid, needsUpgrade } = await verifyStoredSecret(stored, pin);
  if (valid && needsUpgrade) {
    const upgraded = await buildSaltedSha256Record(pin);
    await setItem(keys.pinHash, upgraded);
  }
  return valid;
}

export async function savePatternSecret(
  pattern: number[],
  userId?: string | null
): Promise<void> {
  const keys = buildScopedKeys(userId);
  const serialized = pattern.join('-');
  const saltedHash = await buildSaltedSha256Record(serialized);
  await setItem(keys.patternHash, saltedHash);
  await resetLockAttempts(userId);
}

export async function verifyPatternSecret(
  pattern: number[],
  userId?: string | null
): Promise<boolean> {
  const keys = buildScopedKeys(userId);
  const stored = await getItem(keys.patternHash);
  if (!stored) return false;
  const serialized = pattern.join('-');
  const { valid, needsUpgrade } = await verifyStoredSecret(stored, serialized);
  if (valid && needsUpgrade) {
    const upgraded = await buildSaltedSha256Record(serialized);
    await setItem(keys.patternHash, upgraded);
  }
  return valid;
}

export async function getLockoutState(userId?: string | null): Promise<LockoutState> {
  const keys = buildScopedKeys(userId);
  const [rawAttempts, rawUntil] = await Promise.all([
    getItem(keys.failedAttempts),
    getItem(keys.lockedUntil),
  ]);
  const failedAttempts = Math.max(0, Number.parseInt(rawAttempts ?? '0', 10) || 0);
  const lockedUntilMs = Math.max(0, Number.parseInt(rawUntil ?? '0', 10) || 0);
  const now = Date.now();
  const remainingSeconds = lockedUntilMs > now ? Math.ceil((lockedUntilMs - now) / 1000) : 0;

  return {
    failedAttempts,
    lockedUntilMs,
    remainingSeconds,
  };
}

export async function recordFailedLockAttempt(userId?: string | null): Promise<LockoutState> {
  const keys = buildScopedKeys(userId);
  const current = await getLockoutState(userId);
  const nextAttempts = current.failedAttempts + 1;
  let lockedUntilMs = 0;

  if (nextAttempts >= MAX_FREE_ATTEMPTS) {
    const exponent = Math.min(nextAttempts - MAX_FREE_ATTEMPTS, 5);
    const penaltySeconds = Math.min(BASE_LOCKOUT_SECONDS * 2 ** exponent, MAX_LOCKOUT_SECONDS);
    lockedUntilMs = Date.now() + penaltySeconds * 1000;
  }

  await Promise.all([
    setItem(keys.failedAttempts, String(nextAttempts)),
    setItem(keys.lockedUntil, String(lockedUntilMs)),
  ]);

  return {
    failedAttempts: nextAttempts,
    lockedUntilMs,
    remainingSeconds: lockedUntilMs > 0 ? Math.ceil((lockedUntilMs - Date.now()) / 1000) : 0,
  };
}

export async function resetLockAttempts(userId?: string | null): Promise<void> {
  const keys = buildScopedKeys(userId);
  await Promise.all([deleteItem(keys.failedAttempts), deleteItem(keys.lockedUntil)]);
}

export async function clearAllAppLockSecrets(userId?: string | null): Promise<void> {
  const keys = buildScopedKeys(userId);
  await Promise.all([
    setItem(keys.method, 'none'),
    deleteItem(keys.pinHash),
    deleteItem(keys.pinLength),
    deleteItem(keys.patternHash),
    deleteItem(keys.failedAttempts),
    deleteItem(keys.lockedUntil),
  ]);
}

export async function getHideBalancesPreference(userId?: string | null): Promise<boolean> {
  const keys = buildScopedKeys(userId);
  const raw = await getItem(keys.hideBalances);
  if (raw !== null) {
    return raw === 'true';
  }
  if (userId) {
    const legacy = await getItem(LEGACY_KEYS.hideBalances);
    return legacy === 'true';
  }
  return false;
}

export async function setHideBalancesPreference(
  hidden: boolean,
  userId?: string | null
): Promise<void> {
  const keys = buildScopedKeys(userId);
  await setItem(keys.hideBalances, hidden ? 'true' : 'false');
}

// ---------------------------------------------------------------------------
// API de alto nível consumida pelo AuthProvider (PIN/padrão + flag biométrica)
// ---------------------------------------------------------------------------

export interface AppLockSettings {
  enabled: boolean;
  type: AppLockType;
  biometricEnabled: boolean;
  updatedAt: string | null;
  pinLength?: 4 | 6;
}

const extKey = (userId: string, suffix: string): string =>
  `mobfinance.lock_ext.${userId.replace(/[^a-zA-Z0-9._-]/g, '_')}.${suffix}`;

async function stampLockMeta(userId: string, biometricEnabled: boolean): Promise<void> {
  await Promise.all([
    setItem(extKey(userId, 'biometric'), biometricEnabled ? 'true' : 'false'),
    setItem(extKey(userId, 'updated_at'), new Date().toISOString()),
  ]);
}

export async function getAppLockSettings(userId: string): Promise<AppLockSettings> {
  const [config, biometricRaw, updatedAt] = await Promise.all([
    getAppLockConfig(userId),
    getItem(extKey(userId, 'biometric')),
    getItem(extKey(userId, 'updated_at')),
  ]);

  const type: AppLockType =
    config.method === 'pin' && config.hasPin
      ? 'pin'
      : config.method === 'pattern' && config.hasPattern
        ? 'pattern'
        : 'none';

  return {
    enabled: type !== 'none',
    type,
    biometricEnabled: type !== 'none' && biometricRaw === 'true',
    updatedAt,
    pinLength: config.pinLength,
  };
}

export async function enablePinLock(
  userId: string,
  pin: string,
  biometricEnabled: boolean
): Promise<AppLockSettings> {
  await savePinSecret(pin, userId);
  await saveLockMethod('pin', userId);
  await stampLockMeta(userId, biometricEnabled);
  return getAppLockSettings(userId);
}

export async function enablePatternLock(
  userId: string,
  pattern: number[],
  biometricEnabled: boolean
): Promise<AppLockSettings> {
  await savePatternSecret(pattern, userId);
  await saveLockMethod('pattern', userId);
  await stampLockMeta(userId, biometricEnabled);
  return getAppLockSettings(userId);
}

export async function setBiometricEnabled(
  userId: string,
  enabled: boolean
): Promise<AppLockSettings> {
  await stampLockMeta(userId, enabled);
  return getAppLockSettings(userId);
}

export async function clearAppLockSettings(userId: string): Promise<void> {
  await clearAllAppLockSecrets(userId);
  await Promise.all([
    deleteItem(extKey(userId, 'biometric')),
    deleteItem(extKey(userId, 'updated_at')),
  ]);
}

export function verifyPinLock(userId: string, pin: string): Promise<boolean> {
  return verifyPinSecret(pin, userId);
}

export function verifyPatternLock(userId: string, pattern: number[]): Promise<boolean> {
  return verifyPatternSecret(pattern, userId);
}
