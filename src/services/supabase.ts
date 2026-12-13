import 'react-native-url-polyfill/auto';
import { AppState, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const SUPABASE_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_KEY ?? process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.warn(
    '[MobFinance] EXPO_PUBLIC_SUPABASE_URL ou EXPO_PUBLIC_SUPABASE_KEY não configurada no .env.'
  );
}

const CHUNK_SIZE = 1800;

function sanitizeSecureStoreKey(key: string): string {
  // SecureStore aceita apenas caracteres alfanuméricos, ".", "-" e "_"
  return key.replace(/[^a-zA-Z0-9._-]/g, '_');
}

/**
 * Adapter de armazenamento criptografado sobre `expo-secure-store`.
 * Faz fragmentação automática (chunking) quando a sessão JWT excede o limite
 * por chave do Android Keystore (~2 KB), garantindo sessão persistente sem falhas.
 */
const ExpoSecureStoreAdapter = {
  async getItem(key: string): Promise<string | null> {
    if (Platform.OS === 'web') {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    }

    const safeKey = sanitizeSecureStoreKey(key);
    const chunkCountRaw = await SecureStore.getItemAsync(`${safeKey}.__chunks`);

    if (!chunkCountRaw) {
      return SecureStore.getItemAsync(safeKey);
    }

    const chunkCount = Number.parseInt(chunkCountRaw, 10);
    if (!Number.isFinite(chunkCount) || chunkCount <= 0) {
      return null;
    }

    const chunks: string[] = [];
    for (let i = 0; i < chunkCount; i += 1) {
      const part = await SecureStore.getItemAsync(`${safeKey}.__chunk_${i}`);
      if (part === null) {
        return null;
      }
      chunks.push(part);
    }

    return chunks.join('');
  },

  async setItem(key: string, value: string): Promise<void> {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
      }
      return;
    }

    const safeKey = sanitizeSecureStoreKey(key);
    await this.removeItem(key);

    if (value.length <= CHUNK_SIZE) {
      await SecureStore.setItemAsync(safeKey, value);
      return;
    }

    const chunks: string[] = [];
    for (let offset = 0; offset < value.length; offset += CHUNK_SIZE) {
      chunks.push(value.slice(offset, offset + CHUNK_SIZE));
    }

    for (let i = 0; i < chunks.length; i += 1) {
      await SecureStore.setItemAsync(`${safeKey}.__chunk_${i}`, chunks[i]);
    }
    await SecureStore.setItemAsync(`${safeKey}.__chunks`, String(chunks.length));
  },

  async removeItem(key: string): Promise<void> {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
      return;
    }

    const safeKey = sanitizeSecureStoreKey(key);
    const chunkCountRaw = await SecureStore.getItemAsync(`${safeKey}.__chunks`);

    if (chunkCountRaw) {
      const chunkCount = Number.parseInt(chunkCountRaw, 10);
      if (Number.isFinite(chunkCount) && chunkCount > 0) {
        for (let i = 0; i < chunkCount; i += 1) {
          await SecureStore.deleteItemAsync(`${safeKey}.__chunk_${i}`);
        }
      }
      await SecureStore.deleteItemAsync(`${safeKey}.__chunks`);
    }

    await SecureStore.deleteItemAsync(safeKey);
  },
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    storage: ExpoSecureStoreAdapter,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Em React Native o refresh automático do token deve acompanhar o ciclo de vida do app.
AppState.addEventListener('change', (state) => {
  if (state === 'active') {
    void supabase.auth.startAutoRefresh();
  } else {
    void supabase.auth.stopAutoRefresh();
  }
});

/**
 * Ping leve ao endpoint de saúde do Supabase Auth. Uma resposta HTTP com status < 500
 * e `content-type` diferente de `text/html` prova que o servidor é alcançável;
 * erro de rede, timeout, 5xx ou HTML (captive portal de Wi-Fi) = inalcançável.
 */
export async function checkSupabaseReachable(timeoutMs = 5000): Promise<boolean> {
  if (!SUPABASE_URL) return true; // sem configuração não há o que verificar
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/health`, {
      method: 'GET',
      headers: { apikey: SUPABASE_KEY },
      signal: controller.signal,
    });
    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    return response.status < 500 && !contentType.includes('text/html');
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
