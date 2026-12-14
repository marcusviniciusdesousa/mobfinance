import React from 'react';
import { Redirect, Stack } from 'expo-router';
import { useAuth } from '@/services/auth/AuthProvider';

export default function AuthLayout() {
  const { session, loading } = useAuth();

if (!loading && session) return <Redirect href="/(app)/(tabs)" />;
  return (
    <Stack screenOptions={{ headerShown: false }} />
  );
}
