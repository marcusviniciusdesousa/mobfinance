import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { MobFinanceMark } from './MobFinanceLogo';

interface AnimatedSplashScreenProps {
  onFinish: () => void;
}

export function AnimatedSplashScreen({ onFinish }: AnimatedSplashScreenProps) {
  const containerOpacity = useSharedValue(1);
  const logoScale = useSharedValue(0.72);
  const logoOpacity = useSharedValue(0);
  const glowScale = useSharedValue(0.6);
  const glowOpacity = useSharedValue(0);
  const wordmarkOpacity = useSharedValue(0);
  const wordmarkTranslateY = useSharedValue(14);
  const shimmerX = useSharedValue(-140);

  useEffect(() => {
    // Libera a splash nativa assim que a splash animada estiver montada (zero flash)
    void SplashScreen.hideAsync().catch(() => undefined);

    // 1. Entrada da logo (0 - 440ms)
    logoOpacity.value = withTiming(1, {
      duration: 300,
      easing: Easing.out(Easing.cubic),
    });
    logoScale.value = withSequence(
      withSpring(1.05, { damping: 14, stiffness: 180, mass: 0.8 }),
      withTiming(1, { duration: 180, easing: Easing.out(Easing.quad) })
    );

    // Pulso luminoso radial atrás da marca
    glowOpacity.value = withSequence(
      withTiming(0.32, { duration: 360 }),
      withDelay(420, withTiming(0, { duration: 380 }))
    );
    glowScale.value = withTiming(1.45, {
      duration: 950,
      easing: Easing.out(Easing.cubic),
    });

    // Reflexo luminoso diagonal sobre a logo
    shimmerX.value = withDelay(
      260,
      withTiming(160, { duration: 520, easing: Easing.inOut(Easing.ease) })
    );

    // 2. Revelação da marca MobFinance (240 - 620ms)
    wordmarkOpacity.value = withDelay(
      240,
      withTiming(1, { duration: 340, easing: Easing.out(Easing.cubic) })
    );
    wordmarkTranslateY.value = withDelay(
      240,
      withTiming(0, { duration: 360, easing: Easing.out(Easing.cubic) })
    );

    // 3. Saída estilo Netflix: zoom-in sutil da logo + fade-out do container (940 - 1340ms)
    logoScale.value = withDelay(
      940,
      withTiming(1.18, { duration: 380, easing: Easing.in(Easing.cubic) })
    );
    wordmarkOpacity.value = withDelay(
      900,
      withTiming(0, { duration: 240, easing: Easing.in(Easing.quad) })
    );
    containerOpacity.value = withDelay(
      960,
      withTiming(
        0,
        { duration: 380, easing: Easing.inOut(Easing.cubic) },
        (finished) => {
          if (finished) {
            runOnJS(onFinish)();
          }
        }
      )
    );
  }, [
    containerOpacity,
    glowOpacity,
    glowScale,
    logoOpacity,
    logoScale,
    onFinish,
    shimmerX,
    wordmarkOpacity,
    wordmarkTranslateY,
  ]);

  const containerAnimatedStyle = useAnimatedStyle(() => ({
    opacity: containerOpacity.value,
  }));

  const glowAnimatedStyle = useAnimatedStyle(() => ({
    opacity: glowOpacity.value,
    transform: [{ scale: glowScale.value }],
  }));

  const logoAnimatedStyle = useAnimatedStyle(() => ({
    opacity: logoOpacity.value,
    transform: [{ scale: logoScale.value }],
  }));

  const shimmerAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shimmerX.value }, { rotate: '22deg' }],
  }));

  const wordmarkAnimatedStyle = useAnimatedStyle(() => ({
    opacity: wordmarkOpacity.value,
    transform: [{ translateY: wordmarkTranslateY.value }],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.overlay, containerAnimatedStyle]}
    >
      {/* Halo radial sutil */}
      <Animated.View style={[styles.glowRing, glowAnimatedStyle]} />

      {/* Emblema com brilho */}
      <Animated.View style={[styles.logoBox, logoAnimatedStyle]}>
        <MobFinanceMark size={104} />
        <Animated.View style={[styles.shimmerBar, shimmerAnimatedStyle]} />
      </Animated.View>

      {/* Tipografia MobFinance */}
      <Animated.View style={[styles.wordmarkContainer, wordmarkAnimatedStyle]}>
        <Animated.Text style={styles.brandTitle}>
          Mob<Animated.Text style={styles.brandAccent}>Finance</Animated.Text>
        </Animated.Text>
        <Animated.Text style={styles.brandSubtitle}>
          Controle financeiro inteligente
        </Animated.Text>
      </Animated.View>

      {/* Barra inferior minimalista de carregamento */}
      <View style={styles.footerBadge}>
        <View style={styles.footerDot} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#5E35B1',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 9999,
    elevation: 9999,
  },
  glowRing: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: '#A78BFA',
  },
  logoBox: {
    width: 104,
    height: 104,
    borderRadius: 28,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#1E0B4B',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.35,
    shadowRadius: 20,
    elevation: 12,
  },
  shimmerBar: {
    position: 'absolute',
    top: -30,
    width: 34,
    height: 170,
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
  },
  wordmarkContainer: {
    marginTop: 22,
    alignItems: 'center',
  },
  brandTitle: {
    fontSize: 34,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.7,
  },
  brandAccent: {
    color: '#6EE7B7',
    fontWeight: '700',
  },
  brandSubtitle: {
    marginTop: 6,
    fontSize: 13,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.78)',
    letterSpacing: 0.4,
  },
  footerBadge: {
    position: 'absolute',
    bottom: 52,
    alignItems: 'center',
  },
  footerDot: {
    width: 28,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
});