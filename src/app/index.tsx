import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';

const SLOW_LOADING_THRESHOLD_MS = 8000;

export default function IndexRedirect() {
  const { session, loading } = useAuth();
  const { colors } = useAppTheme();
  const router = useRouter();
  const [slowLoading, setSlowLoading] = useState(false);

  useEffect(() => {
    if (!loading) {
      setSlowLoading(false);
      return;
    }

    const timer = setTimeout(() => setSlowLoading(true), SLOW_LOADING_THRESHOLD_MS);
    return () => clearTimeout(timer);
  }, [loading]);

  if (loading) {
    return (
      <View
        className="flex-1 items-center justify-center px-8"
        style={{ backgroundColor: colors.background }}
      >
        <ActivityIndicator size="large" color={colors.primary} />
        <Text
          className="mt-4 text-center text-base font-medium text-slate-600 dark:text-slate-300"
          accessibilityLiveRegion="polite"
        >
          Carregando sua conta...
        </Text>

        {slowLoading ? (
          <View className="mt-6 items-center">
            <Text className="mb-4 text-center text-sm text-slate-500 dark:text-slate-400">
              Está demorando mais que o esperado. Verifique sua conexão com a internet.
            </Text>
            <Pressable
              onPress={() => router.replace('/(auth)/login')}
              accessibilityRole="button"
              accessibilityLabel="Ir para o login"
              className="rounded-2xl bg-primary px-6 py-3.5 active:opacity-85"
            >
              <Text className="text-sm font-bold text-white">Ir para o login</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    );
  }

  if (session) {
    return <Redirect href="/(app)/(tabs)" />;
  }

  return <Redirect href="/(auth)/login" />;
}
