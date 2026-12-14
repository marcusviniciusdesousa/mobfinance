import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  Appearance,
  Platform,
  useColorScheme as useRNColorScheme,
} from 'react-native';
import { useColorScheme as useNativeWindColorScheme } from 'nativewind';
import * as SecureStore from 'expo-secure-store';
import type { ThemeMode } from '@/types/database';

const THEME_STORAGE_KEY = 'mobfinance.theme_mode';

export interface ThemePalette {
  primary: string;
  primaryLight: string;
  primaryDark: string;
  income: string;
  incomeBright: string;
  expense: string;
  expenseDeep: string;
  background: string;
  card: string;
  text: string;
  textMuted: string;
  border: string;
  primarySoft: string;
  textSecondary: string;
}

/**
 * Paleta neutra inspirada no Mobills: fundos em cinza, cards limpos e o roxo da marca
 * usado apenas como destaque pontual (botões principais, indicadores ativos).
 */
const LIGHT_PALETTE: ThemePalette = {
  primary: '#5E35B1',
  primaryLight: '#7E57C2',
  primaryDark: '#4527A0',
  income: '#26A69A',
  incomeBright: '#10B981',
  expense: '#EF4444',
  expenseDeep: '#E53935',
  background: '#F3F4F6',
  card: '#FFFFFF',
  text: '#111827',
  textMuted: '#6B7280',
  border: '#E5E7EB',
  primarySoft: '#EDE7F6',
  textSecondary: '#4B5563',
};

const DARK_PALETTE: ThemePalette = {
  primary: '#7E57C2',
  primaryLight: '#9575CD',
  primaryDark: '#5E35B1',
  income: '#26A69A',
  incomeBright: '#10B981',
  expense: '#EF4444',
  expenseDeep: '#E53935',
  background: '#121214',
  card: '#1C1C1E',
  text: '#F5F5F7',
  textMuted: '#9CA3AF',
  border: '#2C2C2E',
  primarySoft: '#2A2340',
  textSecondary: '#D1D5DB',
};

interface ThemeContextValue {
  themeMode: ThemeMode;
  resolvedTheme: 'light' | 'dark';
  isDark: boolean;
  colors: ThemePalette;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

async function readStoredThemeMode(): Promise<ThemeMode | null> {
  try {
    if (Platform.OS === 'web') {
      const value = typeof localStorage !== 'undefined' ? localStorage.getItem(THEME_STORAGE_KEY) : null;
      if (value === 'system' || value === 'light' || value === 'dark') {
        return value;
      }
      return null;
    }

    const value = await SecureStore.getItemAsync(THEME_STORAGE_KEY);
    if (value === 'system' || value === 'light' || value === 'dark') {
      return value;
    }
    return null;
  } catch {
    return null;
  }
}

async function writeStoredThemeMode(mode: ThemeMode): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(THEME_STORAGE_KEY, mode);
      }
      return;
    }
    await SecureStore.setItemAsync(THEME_STORAGE_KEY, mode);
  } catch {
    // Falha silenciosa ao persistir preferência visual; estado em memória permanece ativo
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useRNColorScheme();
  const { colorScheme: nwColorScheme, setColorScheme } = useNativeWindColorScheme();
  const [themeMode, setThemeModeState] = useState<ThemeMode>('system');

  /**
   * No Android (React Native 0.81+), `react-native-css-interop` chama
   * `Appearance.setColorScheme(null)` quando recebe `'system'`, causando NullPointerException
   * na bridge nativa. Por isso só aplicamos `'light'`/`'dark'` via NativeWind no Android e usamos
   * `'unspecified'` em `Appearance.setColorScheme` ao restaurar o modo automático do sistema.
   */
  const applyPlatformTheme = useCallback(
    (mode: ThemeMode, isInitialLoad = false) => {
      try {
        if (mode === 'light' || mode === 'dark') {
          setColorScheme(mode);
          return;
        }

        if (Platform.OS !== 'android') {
          setColorScheme('system');
          return;
        }

        // Na inicialização com 'system', o app já segue o sistema via userInterfaceStyle: 'automatic'
        if (!isInitialLoad) {
          Appearance.setColorScheme(
            'unspecified' as Parameters<typeof Appearance.setColorScheme>[0]
          );
        }
      } catch {
        // Evita crash nativo caso o dispositivo/emulador não suporte alteração dinâmica
      }
    },
    [setColorScheme]
  );

  useEffect(() => {
    let mounted = true;

    readStoredThemeMode().then((saved) => {
      if (!mounted) return;
      const initialMode: ThemeMode = saved ?? 'system';
      setThemeModeState(initialMode);
      applyPlatformTheme(initialMode, true);
    });

    return () => {
      mounted = false;
    };
  }, [applyPlatformTheme]);

  const setThemeMode = useCallback(
    async (mode: ThemeMode) => {
      setThemeModeState(mode);
      applyPlatformTheme(mode, false);
      await writeStoredThemeMode(mode);
    },
    [applyPlatformTheme]
  );

  const resolvedTheme: 'light' | 'dark' = useMemo(() => {
    if (themeMode === 'light' || themeMode === 'dark') {
      return themeMode;
    }
    return systemScheme === 'dark' || nwColorScheme === 'dark' ? 'dark' : 'light';
  }, [themeMode, nwColorScheme, systemScheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      themeMode,
      resolvedTheme,
      isDark: resolvedTheme === 'dark',
      colors: resolvedTheme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE,
      setThemeMode,
    }),
    [themeMode, resolvedTheme, setThemeMode]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useAppTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useAppTheme deve ser usado dentro de um ThemeProvider');
  }
  return context;
}
