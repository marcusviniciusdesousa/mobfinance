import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

export type LockMethod = 'none' | 'biometric' | 'pin' | 'pattern';

export interface AppLockConfig {
  method: LockMethod;
  pinLength: 4 | 6;
  hasPin: boolean;
  hasPattern: boolean;
}

const KEYS = {
  method: 'mobfinance.lock_method',
  pinHash: 'mobfinance.lock_pin_hash',
  pinLength: 'mobfinance.lock_pin_length',
  patternHash: 'mobfinance.lock_pattern_hash',
  hideBalances: 'mobfinance.hide_balances',
} as const;

const DIGEST_SALT = 'mobfinance::v1::lock::salt';

/**
 * Gera um digest determinístico com salt para nunca gravar PIN ou Padrão em texto puro,
 * mesmo dentro do armazenamento criptografado do `expo-secure-store`.
 */
function hashSecret(secret: string): string {
  const input = `${DIGEST_SALT}:${secret}`;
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

export async function getAppLockConfig(): Promise<AppLockConfig> {
  const [rawMethod, rawPinLength, rawPinHash, rawPatternHash] = await Promise.all([
    getItem(KEYS.method),
    getItem(KEYS.pinLength),
    getItem(KEYS.pinHash),
    getItem(KEYS.patternHash),
  ]);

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

export async function saveLockMethod(method: LockMethod): Promise<void> {
  await setItem(KEYS.method, method);
}

export async function savePinSecret(pin: string): Promise<void> {
  const length: 4 | 6 = pin.length === 6 ? 6 : 4;
  await Promise.all([
    setItem(KEYS.pinHash, hashSecret(pin)),
    setItem(KEYS.pinLength, String(length)),
  ]);
}

export async function verifyPinSecret(pin: string): Promise<boolean> {
  const stored = await getItem(KEYS.pinHash);
  if (!stored) return false;
  return stored === hashSecret(pin);
}

export async function savePatternSecret(pattern: number[]): Promise<void> {
  const serialized = pattern.join('-');
  await setItem(KEYS.patternHash, hashSecret(serialized));
}

export async function verifyPatternSecret(pattern: number[]): Promise<boolean> {
  const stored = await getItem(KEYS.patternHash);
  if (!stored) return false;
  return stored === hashSecret(pattern.join('-'));
}

export async function clearAllAppLockSecrets(): Promise<void> {
  await Promise.all([
    setItem(KEYS.method, 'none'),
    deleteItem(KEYS.pinHash),
    deleteItem(KEYS.pinLength),
    deleteItem(KEYS.patternHash),
  ]);
}

export async function getHideBalancesPreference(): Promise<boolean> {
  const raw = await getItem(KEYS.hideBalances);
  return raw === 'true';
}

export async function setHideBalancesPreference(hidden: boolean): Promise<void> {
  await setItem(KEYS.hideBalances, hidden ? 'true' : 'false');
}
