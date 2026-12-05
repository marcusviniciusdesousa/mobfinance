import React from 'react';
import { Text, View } from 'react-native';
import { Building2, Wallet } from 'lucide-react-native';
import { getBankPreset } from '@/constants/banks';

interface BankBadgeProps {
  bankPreset?: string | null;
  fallbackColor?: string;
  colorOverride?: string;
  shape?: 'rounded' | 'circle';
  size?: 'sm' | 'md' | 'lg';
}

export function BankBadge({
  bankPreset,
  fallbackColor,
  colorOverride,
  shape = 'rounded',
  size = 'md',
}: BankBadgeProps) {
  const preset = getBankPreset(bankPreset);
  const bgColor =
    colorOverride ?? (bankPreset ? preset.primaryColor : (fallbackColor ?? preset.primaryColor));
  const textColor = colorOverride ? '#FFFFFF' : bankPreset ? preset.textColor : '#FFFFFF';

  const dimensions = `${
    size === 'sm' ? 'h-9 w-9' : size === 'lg' ? 'h-12 w-12' : 'h-11 w-11'
  } ${shape === 'circle' ? 'rounded-full' : size === 'sm' ? 'rounded-xl' : 'rounded-2xl'}`;
  const fontSize = size === 'sm' ? 'text-[10px]' : size === 'lg' ? 'text-xs' : 'text-[11px]';

  return (
    <View
      className={`${dimensions} items-center justify-center shadow-xs`}
      style={{ backgroundColor: bgColor }}
    >
      {preset.icon === 'wallet' ? (
        <Wallet size={size === 'sm' ? 16 : 20} color={textColor} />
      ) : preset.icon === 'building' && !bankPreset ? (
        <Building2 size={size === 'sm' ? 16 : 20} color={textColor} />
      ) : (
        <Text className={`${fontSize} font-extrabold tracking-tight`} style={{ color: textColor }}>
          {preset.badgeText}
        </Text>
      )}
    </View>
  );
}
