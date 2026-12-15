import 'react-native-gesture-handler';
import '../../global.css';
import React, { useState } from 'react';
import { View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from '@/services/auth/AuthProvider';
import { ThemeProvider, useAppTheme } from '@/theme/ThemeProvider';
import { OfflineBlocker } from '@/components/common/OfflineBlocker';
import { CustomCalculatorKeyboard } from '@/components/common/CustomCalculatorKeyboard';
import { FeedbackProvider } from '@/components/common/FeedbackProvider';
import { AnimatedSplashScreen } from '@/components/brand/AnimatedSplashScreen';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

const RootNavigator = () => {
  const { isDark, colors } = useAppTheme();

  return (
    <OfflineBlocker>
      <CustomCalculatorKeyboard>
        <StatusBar style={isDark ? 'light' : 'dark'} backgroundColor={colors.background} />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
            animation: 'fade_from_bottom',
          }}
        />
      </CustomCalculatorKeyboard>
    </OfflineBlocker>
  );
};

export default function RootLayout() {
  const [splashFinished, setSplashFinished] = useState(false);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <FeedbackProvider>
            <AuthProvider>
              <View style={{ flex: 1 }}>
                <RootNavigator />
                {!splashFinished ? (
                  <AnimatedSplashScreen onFinish={() => setSplashFinished(true)} />
                ) : null}
              </View>
            </AuthProvider>
          </FeedbackProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}