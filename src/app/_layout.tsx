import '../../global.css';
import React, { useEffect } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Slot, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppLockScreen } from '@/components/security/AppLockScreen';
import { CustomCalculatorKeyboard } from '@/components/common/CustomCalculatorKeyboard';
import { initializeDatabase } from '@/database/sqlite';
import { AuthProvider, useAuth } from '@/services/auth/AuthProvider';
import { syncEngine } from '@/services/syncEngine';
import { ThemeProvider, useAppTheme } from '@/theme/ThemeProvider';

// Garante a criação imediata do banco SQLite local na inicialização do app
initializeDatabase();

function RootNavigationGuard() {
  const { session, isLoading, isLocked } = useAuth();
  const { isDark, colors } = useAppTheme();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    const stopSync = syncEngine.start();
    return () => {
      stopSync();
    };
  }, []);

  useEffect(() => {
    if (isLoading) return;

    const inAuthGroup = segments[0] === '(auth)';

    if (!session && !inAuthGroup) {
      router.replace('/(auth)/login');
    } else if (session && inAuthGroup) {
      router.replace('/(app)');
    }
  }, [session, isLoading, segments, router]);

  if (isLoading) {
    return (
      <View
        className="flex-1 items-center justify-center"
        style={{ backgroundColor: colors.background }}
      >
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <ActivityIndicator size="large" color="#5E35B1" />
        <Text className="mt-4 text-sm font-medium text-slate-500 dark:text-slate-400">
          Carregando MobFinance...
        </Text>
      </View>
    );
  }

  return (
    <View className="flex-1" style={{ backgroundColor: colors.background }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Slot />
      {session && isLocked ? <AppLockScreen /> : null}
    </View>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AuthProvider>
            <CustomCalculatorKeyboard>
              <RootNavigationGuard />
            </CustomCalculatorKeyboard>
          </AuthProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
