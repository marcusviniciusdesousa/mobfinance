import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Redirect, Stack } from 'expo-router';
import { useAuth } from '@/services/auth/AuthProvider';
import { TransactionModalProvider } from '@/components/transactions/TransactionModalProvider';
import { useAppTheme } from '@/theme/ThemeProvider';

export default function AppGroupLayout() {
  const { session, loading } = useAuth();
  const { colors } = useAppTheme();

  if (loading) {
    return (
      <View
        className="flex-1 items-center justify-center"
        style={{ backgroundColor: colors.background }}
      >
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }
  if (!session) return <Redirect href="/(auth)/login" />;

  return (
    <TransactionModalProvider>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="accounts" />
        <Stack.Screen name="cards" />
        <Stack.Screen name="categories" />
        <Stack.Screen name="goals" />
        <Stack.Screen name="charts" />
        <Stack.Screen name="monthly-balance" />
        <Stack.Screen name="calendar" />
        <Stack.Screen name="home-cards" />
        <Stack.Screen name="profile" />
        <Stack.Screen name="settings" />
      </Stack>
    </TransactionModalProvider>
  );
}
