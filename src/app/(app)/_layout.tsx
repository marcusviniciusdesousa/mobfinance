import React from 'react';
import { Stack } from 'expo-router';
import { TransactionModalProvider } from '@/components/transactions/TransactionModalProvider';

export default function AppGroupLayout() {
  return (
    <TransactionModalProvider>
      <Stack screenOptions={{ headerShown: false }}>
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
