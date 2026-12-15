import React from 'react';
import { Text, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  Rect,
  Stop,
} from 'react-native-svg';

export interface MobFinanceLogoProps {
  size?: number;
  variant?: 'mark' | 'horizontal' | 'stacked';
  theme?: 'onBrand' | 'light' | 'dark';
  showTagline?: boolean;
}

export function MobFinanceMark({
  size = 88,
  monochrome = false,
}: {
  size?: number;
  monochrome?: boolean;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 120 120" fill="none">
      <Defs>
        <LinearGradient id="mobBgGrad" x1="12" y1="8" x2="108" y2="112" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#7C52D9" />
          <Stop offset="0.55" stopColor="#5E35B1" />
          <Stop offset="1" stopColor="#3F1F88" />
        </LinearGradient>
        <LinearGradient id="mobStrokeGrad" x1="28" y1="32" x2="92" y2="88" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#FFFFFF" />
          <Stop offset="1" stopColor="#E9D8FD" />
        </LinearGradient>
        <LinearGradient id="mobAccentGrad" x1="78" y1="24" x2="98" y2="46" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#6EE7B7" />
          <Stop offset="1" stopColor="#10B981" />
        </LinearGradient>
      </Defs>

      {/* Container Squircle */}
      {!monochrome ? (
        <>
          <Rect x="4" y="4" width="112" height="112" rx="30" fill="url(#mobBgGrad)" />
          <Rect
            x="5.5"
            y="5.5"
            width="109"
            height="109"
            rx="28.5"
            stroke="#FFFFFF"
            strokeOpacity={0.18}
            strokeWidth="2"
          />
        </>
      ) : null}

      {/* Pilar esquerdo do monograma "M" */}
      <Rect
        x="27"
        y="44"
        width="13"
        height="46"
        rx="6.5"
        fill={monochrome ? '#FFFFFF' : 'url(#mobStrokeGrad)'}
      />

      {/* Traço diagonal dinâmico central ("M" + pulso de crescimento) */}
      <Path
        d="M33.5 47.5L60 72.5L86.5 42.5"
        stroke={monochrome ? '#FFFFFF' : 'url(#mobStrokeGrad)'}
        strokeWidth="12.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Pilar direito ascendente */}
      <Rect
        x="80"
        y="38"
        width="13"
        height="52"
        rx="6.5"
        fill={monochrome ? '#FFFFFF' : 'url(#mobStrokeGrad)'}
      />

      {/* Ponto de destaque de saldo positivo / crescimento */}
      <Circle
        cx="86.5"
        cy="26.5"
        r="6.5"
        fill={monochrome ? '#FFFFFF' : 'url(#mobAccentGrad)'}
      />
    </Svg>
  );
}

export function MobFinanceLogo({
  size = 88,
  variant = 'stacked',
  theme = 'onBrand',
  showTagline = false,
}: MobFinanceLogoProps) {
  const primaryTextColor =
    theme === 'onBrand' ? '#FFFFFF' : theme === 'dark' ? '#F8FAFC' : '#1E1B4B';
  const accentTextColor =
    theme === 'onBrand' ? '#6EE7B7' : theme === 'dark' ? '#A78BFA' : '#5E35B1';
  const taglineColor =
    theme === 'onBrand'
      ? 'rgba(255, 255, 255, 0.78)'
      : theme === 'dark'
        ? '#94A3B8'
        : '#64748B';

  if (variant === 'mark') {
    return <MobFinanceMark size={size} />;
  }

  const isHorizontal = variant === 'horizontal';
  const titleSize = isHorizontal ? Math.round(size * 0.52) : Math.round(size * 0.34);

  return (
    <View
      style={{
        flexDirection: isHorizontal ? 'row' : 'column',
        alignItems: 'center',
        gap: isHorizontal ? 12 : 16,
      }}
    >
      <MobFinanceMark size={size} />
      <View style={{ alignItems: isHorizontal ? 'flex-start' : 'center' }}>
        <Text
          style={{
            fontSize: titleSize,
            fontWeight: '800',
            letterSpacing: -0.6,
            color: primaryTextColor,
          }}
        >
          Mob<Text style={{ color: accentTextColor, fontWeight: '700' }}>Finance</Text>
        </Text>
        {showTagline ? (
          <Text
            style={{
              marginTop: 4,
              fontSize: 13,
              fontWeight: '600',
              letterSpacing: 0.3,
              color: taglineColor,
            }}
          >
            Controle financeiro inteligente
          </Text>
        ) : null}
      </View>
    </View>
  );
}